import { prisma } from "@/lib/db";
import { startOfParisDay } from "./tier-assignment";

export const OUTBOUND_TIERS = ["B", "C", "D"] as const;
export const DEFAULT_DAILY_CAP = 25;
const HANDLE_RE = /^[a-z0-9._]{1,30}$/;
const RESERVED_PATHS = new Set(["p", "reel", "reels", "explore", "stories", "tv", "accounts"]);
const MATCH_INTERVAL_MS = 5 * 60 * 1000;
const REPLY_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;

export const DEFAULT_IG_OUTBOUND_TEMPLATE =
  "Hello {salon} 👋 Ici l'équipe Glaura. On aide les salons de {ville} à remplir leur agenda : réservation en ligne + Laura, une assistante qui répond à tes DM Instagram et WhatsApp et prend les RDV pour toi, même le soir. Ça te dit que je te montre en 10 min ce que ça donnerait pour ton salon ?";

export function normalizeHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let v = raw.trim();
  if (/instagram\.com/i.test(v)) {
    const path = v.replace(/^[a-z]+:\/\//i, "").replace(/^[^/]*instagram\.com/i, "").split(/[?#]/)[0];
    const first = path.split("/").filter(Boolean)[0] ?? "";
    if (RESERVED_PATHS.has(first.toLowerCase())) return null;
    v = first;
  }
  v = v.replace(/^@/, "").toLowerCase();
  return HANDLE_RE.test(v) ? v : null;
}

export function renderOutboundDm(template: string, vars: { salon: string; city?: string | null }): string {
  const city = vars.city?.trim();
  const withCity = city ? template.replaceAll("{ville}", city) : template.replaceAll(/ (?:de|à|a|d') ?\{ville\}/gi, "").replaceAll("{ville}", "");
  return withCity.replaceAll("{salon}", vars.salon.trim());
}

export type OutboundCandidate = {
  id: string; name: string; city: string | null; tamTier: string; handle: string;
  instagramFollowers: number | null; text: string;
};

const candidateWhere = {
  tamTier: { in: [...OUTBOUND_TIERS] as string[] },
  isAccountHead: true,
  status: "NOUVEAU" as const,
  assignedToId: null,
  closedInSirene: false,
  igStatus: "CONFIRME" as const,
  instagram: { not: null },
  outboundDm: null,
};

export async function getConfig() {
  const c = await prisma.crmAutomationConfig.findUnique({ where: { id: "default" } });
  return { cap: c?.igOutboundDailyCap ?? DEFAULT_DAILY_CAP, template: c?.igOutboundTemplate?.trim() || DEFAULT_IG_OUTBOUND_TEMPLATE };
}

async function knownHandles(handles: string[]): Promise<Set<string>> {
  if (handles.length === 0) return new Set();
  const rows = await prisma.instagramConversation.findMany({
    where: { channel: "instagram", OR: handles.map((h) => ({ username: { equals: h, mode: "insensitive" as const } })) },
    select: { username: true },
  });
  return new Set(rows.map((r) => r.username?.toLowerCase()).filter((u): u is string => !!u));
}

type Row = { id: string; name: string; city: string | null; tamTier: string | null; instagram: string | null; instagramFollowers: number | null };

function toCandidates(rows: Row[], template: string, known: Set<string>): OutboundCandidate[] {
  const seen = new Set<string>();
  const out: OutboundCandidate[] = [];
  for (const r of rows) {
    const handle = normalizeHandle(r.instagram);
    if (!handle || seen.has(handle) || known.has(handle)) continue;
    seen.add(handle);
    out.push({ id: r.id, name: r.name, city: r.city, tamTier: r.tamTier ?? "D", handle, instagramFollowers: r.instagramFollowers, text: renderOutboundDm(template, { salon: r.name, city: r.city }) });
  }
  return out;
}

const rowSelect = { id: true, name: true, city: true, tamTier: true, instagram: true, instagramFollowers: true } as const;

export async function getOutboundQueue({ limit }: { limit: number }): Promise<OutboundCandidate[]> {
  if (limit <= 0) return [];
  const { template } = await getConfig();
  const rows = await prisma.prospect.findMany({
    where: candidateWhere,
    orderBy: [{ tamTier: "asc" }, { tamPriority: { sort: "desc", nulls: "last" } }], // B < C < D
    take: limit * 3,
    select: rowSelect,
  });
  const handles = rows.map((r) => normalizeHandle(r.instagram)).filter((h): h is string => !!h);
  return toCandidates(rows, template, await knownHandles(handles)).slice(0, limit);
}

/** Re-check a single prospect against the queue filters (used before marking sent). */
export async function findValidCandidate(prospectId: string): Promise<OutboundCandidate | null> {
  const [{ template }, row] = await Promise.all([
    getConfig(),
    prisma.prospect.findFirst({ where: { id: prospectId, ...candidateWhere }, select: rowSelect }),
  ]);
  if (!row) return null;
  const handle = normalizeHandle(row.instagram);
  return toCandidates([row], template, await knownHandles(handle ? [handle] : []))[0] ?? null;
}

export async function countSentToday(now: Date = new Date()): Promise<number> {
  return prisma.outboundDm.count({ where: { sentAt: { gte: startOfParisDay(now) }, status: { in: ["SENT", "REPLIED"] } } });
}

export function getRecentReplies(days: number, now: Date = new Date()) {
  return prisma.outboundDm.findMany({
    where: { status: "REPLIED", repliedAt: { gte: new Date(now.getTime() - days * 24 * 60 * 60 * 1000) } },
    orderBy: { repliedAt: "desc" },
    take: 50,
    include: { prospect: { select: { name: true, assignedTo: { select: { name: true, email: true } } } } },
  });
}

export type DmRef = { id: string; handle: string; sentAt: Date; prospectId: string };
export type ConvRef = { id: string; username: string | null; lastInboundAt: Date | null; salonId: string | null };
export type ReplyMatch = { dmId: string; prospectId: string; conversationId: string; repliedAt: Date; conversationSalonId: string | null };

export function planReplyMatches(dms: DmRef[], conversations: ConvRef[]): ReplyMatch[] {
  const byUser = new Map<string, ConvRef[]>();
  for (const c of conversations) {
    const u = c.username?.toLowerCase();
    if (u) byUser.set(u, [...(byUser.get(u) ?? []), c]);
  }
  const matches: ReplyMatch[] = [];
  for (const dm of dms) {
    const hit = (byUser.get(dm.handle.toLowerCase()) ?? [])
      .filter((c) => c.lastInboundAt && c.lastInboundAt > dm.sentAt)
      .sort((a, b) => a.lastInboundAt!.getTime() - b.lastInboundAt!.getTime())[0];
    if (hit?.lastInboundAt) matches.push({ dmId: dm.id, prospectId: dm.prospectId, conversationId: hit.id, repliedAt: hit.lastInboundAt, conversationSalonId: hit.salonId });
  }
  return matches;
}

async function pickOwner(): Promise<string | null> {
  const reps = await prisma.user.findMany({
    where: { active: true, isFounder: false, role: "COMMERCIAL" },
    select: { id: true, _count: { select: { assignedProspects: true } } },
    orderBy: { createdAt: "asc" },
  });
  const best = [...reps].sort((a, b) => a._count.assignedProspects - b._count.assignedProspects)[0];
  if (best) return best.id;
  const founder = await prisma.user.findFirst({ where: { active: true, isFounder: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return founder?.id ?? null;
}

export async function matchOutboundReplies(now: Date = new Date()): Promise<{ checked: number; matched: number }> {
  const dms = await prisma.outboundDm.findMany({
    where: { status: "SENT", sentAt: { gte: new Date(now.getTime() - REPLY_WINDOW_MS) } },
    select: { id: true, handle: true, sentAt: true, prospectId: true },
    take: 500,
  });
  const refs: DmRef[] = dms.flatMap((d) => (d.sentAt ? [{ ...d, sentAt: d.sentAt }] : []));
  if (refs.length === 0) return { checked: 0, matched: 0 };
  const conversations = await prisma.instagramConversation.findMany({
    where: { channel: "instagram", OR: refs.map((d) => ({ username: { equals: d.handle, mode: "insensitive" as const } })) },
    select: { id: true, username: true, lastInboundAt: true, salonId: true },
  });
  let matched = 0;
  for (const m of planReplyMatches(refs, conversations)) {
    const prospect = await prisma.prospect.findUnique({ where: { id: m.prospectId }, select: { name: true, salonId: true, assignedToId: true } });
    if (!prospect) continue;
    const owner = prospect.assignedToId ?? (await pickOwner());
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.outboundDm.updateMany({
        where: { id: m.dmId, status: "SENT" },
        data: { status: "REPLIED", repliedAt: m.repliedAt, conversationId: m.conversationId },
      });
      if (count === 0) return false;
      if (prospect.salonId && !m.conversationSalonId) {
        await tx.instagramConversation.updateMany({ where: { id: m.conversationId, salonId: null }, data: { salonId: prospect.salonId } });
      }
      if (!prospect.assignedToId && owner) {
        await tx.prospect.updateMany({ where: { id: m.prospectId, assignedToId: null }, data: { assignedToId: owner, routedAt: now } });
      }
      // Re-read: someone may have claimed the prospect since we picked `owner`.
      const assignee = (await tx.prospect.findUnique({ where: { id: m.prospectId }, select: { assignedToId: true } }))?.assignedToId ?? owner;
      if (assignee) {
        await tx.salesTask.createMany({
          data: [{
            requestKey: `ig-reply:${m.prospectId}`,
            title: `[IG] ${prospect.name} a répondu au DM — qualifier et proposer une démo`,
            dueAt: now,
            assignedToId: assignee,
            prospectId: m.prospectId,
            instagramConversationId: m.conversationId,
          }],
          skipDuplicates: true,
        });
      }
      return true;
    });
    if (done) matched++;
  }
  return { checked: refs.length, matched };
}

export function startIgOutboundReplyMatcher() {
  let running = false;
  const poll = async () => {
    if (running) return;
    running = true;
    try { await matchOutboundReplies(); }
    catch { console.error("Le suivi des réponses aux DM Instagram sortants est temporairement indisponible."); }
    finally { running = false; }
  };
  void poll();
  const timer = setInterval(() => { void poll(); }, MATCH_INTERVAL_MS); timer.unref();
  return () => clearInterval(timer);
}
