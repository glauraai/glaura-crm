import { prisma } from "@/lib/db";
import { isDecemberPause } from "./scoring";

export type RoutableKind = "prospect" | "salon";

export const FOUNDER_TIERS = ["S", "S_A_SOURCER"] as const;
export const REP_TIERS = ["A", "A_SOURCER"] as const;
export const ROUTABLE_TIERS: string[] = [...FOUNDER_TIERS, ...REP_TIERS];

export type TierCandidate = { id: string; kind: RoutableKind; tier: string };
export type TierAssignment = { candidateId: string; kind: RoutableKind; userId: string; tier: string };
export type TierCaps = { founder: number; rep: number };

type Lane = "founder" | "rep";

function laneForTier(tier: string): Lane | null {
  if ((FOUNDER_TIERS as readonly string[]).includes(tier)) return "founder";
  if ((REP_TIERS as readonly string[]).includes(tier)) return "rep";
  return null;
}

/**
 * Pure planner. Candidates come pre-sorted by priority. Each is given to the
 * least-loaded user of its lane (today's routed count + this run), ties broken
 * by the order of the user list, never beyond the lane's daily cap.
 */
export function planTierAssignments(input: {
  candidates: TierCandidate[];
  founders: string[];
  reps: string[];
  alreadyRoutedToday: Record<string, number>;
  caps: TierCaps;
}): TierAssignment[] {
  const load = new Map<string, number>();
  const loadOf = (id: string) => load.get(id) ?? input.alreadyRoutedToday[id] ?? 0;
  const lanes: Record<Lane, { users: string[]; cap: number }> = {
    founder: { users: input.founders, cap: input.caps.founder },
    rep: { users: input.reps, cap: input.caps.rep },
  };

  const plan: TierAssignment[] = [];
  for (const c of input.candidates) {
    const lane = laneForTier(c.tier);
    if (!lane) continue;
    const { users, cap } = lanes[lane];
    let best: string | null = null;
    for (const u of users) {
      if (loadOf(u) >= cap) continue;
      if (best === null || loadOf(u) < loadOf(best)) best = u;
    }
    if (best === null) continue;
    load.set(best, loadOf(best) + 1);
    plan.push({ candidateId: c.id, kind: c.kind, userId: best, tier: c.tier });
  }
  return plan;
}

export type TierTaskSpec = { title: string; dueInDays: number };

export function tasksForTier(tier: string, salonName: string): TierTaskSpec[] {
  const lane = laneForTier(tier);
  if (!lane) return [];
  const sourcing: TierTaskSpec[] = tier.endsWith("_SOURCER")
    ? [{ title: `[Sourcing] Trouver le contact décideur — ${salonName}`, dueInDays: 1 }]
    : [];
  if (lane === "founder") {
    return [...sourcing, { title: `[S] Appeler / visiter ${salonName} sous 48 h`, dueInDays: 2 }];
  }
  return [
    ...sourcing,
    { title: `[A · 1/3] Appel découverte — ${salonName}`, dueInDays: 1 },
    { title: `[A · 2/3] DM Instagram depuis le CRM — ${salonName}`, dueInDays: 4 },
    { title: `[A · 3/3] Appel de relance — ${salonName}`, dueInDays: 10 },
  ];
}

/** Start of the current day in Europe/Paris, as a UTC instant. */
export function startOfParisDay(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const sinceMidnightMs = ((n("hour") * 60 + n("minute")) * 60 + n("second")) * 1000;
  return new Date(now.getTime() - sinceMidnightMs - now.getMilliseconds());
}

export type TierRunSummary = {
  dryRun: boolean;
  skippedReason?: "disabled" | "december_pause";
  planned: number;
  assigned: Record<string, number>;
  skipped: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const CANDIDATE_LIMIT = 500;

export async function runTierAssignment(opts: {
  now?: Date;
  dryRun?: boolean;
  force?: boolean;
} = {}): Promise<TierRunSummary> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? false;
  const empty = { dryRun, planned: 0, assigned: {}, skipped: 0 };

  const config = await prisma.crmAutomationConfig.findUnique({ where: { id: "default" } });
  if (!opts.force && !config?.tierRoutingEnabled) return { ...empty, skippedReason: "disabled" };
  if ((config?.decemberPauseEnabled ?? true) && isDecemberPause(now)) {
    return { ...empty, skippedReason: "december_pause" };
  }
  const caps: TierCaps = { founder: config?.founderDailyCap ?? 10, rep: config?.repDailyCap ?? 15 };

  const [founderUsers, repUsers] = await Promise.all([
    prisma.user.findMany({ where: { active: true, isFounder: true }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.user.findMany({
      where: { active: true, isFounder: false, role: "COMMERCIAL" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
  ]);

  const dayStart = startOfParisDay(now);
  const routedWhere = { routedAt: { gte: dayStart }, assignedToId: { not: null } };
  const [routedProspects, routedSalons, prospects, salons] = await Promise.all([
    prisma.prospect.groupBy({ by: ["assignedToId"], where: routedWhere, _count: { _all: true } }),
    prisma.salon.groupBy({ by: ["assignedToId"], where: routedWhere, _count: { _all: true } }),
    prisma.prospect.findMany({
      where: {
        isAccountHead: true,
        status: { in: ["NOUVEAU", "EN_TOURNEE"] },
        assignedToId: null,
        closedInSirene: false,
        tamTier: { in: ROUTABLE_TIERS },
      },
      orderBy: { tamPriority: { sort: "desc", nulls: "last" } },
      take: CANDIDATE_LIMIT,
      select: { id: true, name: true, tamTier: true, tamPriority: true },
    }),
    prisma.salon.findMany({
      where: { archivedAt: null, assignedToId: null, tamTier: { in: ROUTABLE_TIERS } },
      take: CANDIDATE_LIMIT,
      select: { id: true, name: true, tamTier: true, prospect: { select: { tamPriority: true } } },
    }),
  ]);

  const alreadyRoutedToday: Record<string, number> = {};
  for (const row of [...routedProspects, ...routedSalons]) {
    if (row.assignedToId) {
      alreadyRoutedToday[row.assignedToId] = (alreadyRoutedToday[row.assignedToId] ?? 0) + row._count._all;
    }
  }

  const pool = [
    ...prospects.map((p) => ({ id: p.id, kind: "prospect" as const, tier: p.tamTier!, name: p.name, priority: p.tamPriority })),
    ...salons.map((s) => ({ id: s.id, kind: "salon" as const, tier: s.tamTier!, name: s.name, priority: s.prospect?.tamPriority ?? null })),
  ].sort((a, b) => (b.priority ?? -Infinity) - (a.priority ?? -Infinity));
  const byKey = new Map(pool.map((c) => [`${c.kind}:${c.id}`, c]));

  const plan = planTierAssignments({
    candidates: pool,
    founders: founderUsers.map((u) => u.id),
    reps: repUsers.map((u) => u.id),
    alreadyRoutedToday,
    caps,
  });

  const assigned: Record<string, number> = {};
  let skipped = 0;
  for (const a of plan) {
    if (dryRun) {
      assigned[a.userId] = (assigned[a.userId] ?? 0) + 1;
      continue;
    }
    const name = byKey.get(`${a.kind}:${a.candidateId}`)?.name ?? "";
    const ok = await prisma.$transaction(async (tx) => {
      const where = { id: a.candidateId, assignedToId: null };
      const data = { assignedToId: a.userId, routedAt: now };
      const { count } = a.kind === "prospect"
        ? await tx.prospect.updateMany({ where, data })
        : await tx.salon.updateMany({ where, data });
      if (count === 0) return false;
      await tx.salesTask.createMany({
        data: tasksForTier(a.tier, name).map((t, i) => ({
          requestKey: `tier-route:${a.kind}:${a.candidateId}:${i + 1}`,
          title: t.title,
          dueAt: new Date(now.getTime() + t.dueInDays * DAY_MS),
          assignedToId: a.userId,
          ...(a.kind === "prospect" ? { prospectId: a.candidateId } : { salonId: a.candidateId }),
        })),
        skipDuplicates: true,
      });
      return true;
    });
    if (ok) assigned[a.userId] = (assigned[a.userId] ?? 0) + 1;
    else skipped++;
  }

  return { dryRun, planned: plan.length, assigned, skipped };
}
