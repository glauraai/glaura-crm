import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { loadVigieConfig, resolveVigieAdminId } from "./assignees";
import { addBusinessMinutes } from "./business-hours";

export const LEAD_LOOKBACK_DAYS = 14;
export const DM_REPLY_WINDOW_HOURS = 24;
export const MAX_NEW_TASKS_PER_SWEEP = 50;
export const AUTO_CLOSE_OUTCOME = "Résolu automatiquement (VIGIE)";
export const LEAD_SUPERSEDED_OUTCOME = "Remplacé par une nouvelle demande (VIGIE)";
export const DM_EXPIRED_OUTCOME = "Fenêtre de réponse 24 h expirée (VIGIE)";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const VIGIE_KEY_PREFIX = "vigie-";
const LEAD_KEY_PREFIX = "vigie-lead:";
const DM_KEY_PREFIX = "vigie-dm:";
const LOG = "[VIGIE leads]";

export type VigieLeadSweepResult = {
  callbackOverdue: number;
  dmOverdue: number;
  escalated: number;
  suggestionsCreated: number;
  suggestionsExpired: number;
  tasksAutoClosed: number;
  skippedReason?: string;
};

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export type StageChange = { toStage: string; source: string; createdAt: Date };

export type TouchEvidence = {
  submittedAt: Date;
  activities: ReadonlyArray<{ userId: string | null; createdAt: Date }>;
  tasks: ReadonlyArray<{ doneAt: Date | null; requestKey: string | null }>;
  stageChanges?: ReadonlyArray<StageChange>;
};

/** A stage change a person made (or an agent suggestion a person approved). SYSTEM records don't
 *  count: the lead route writes its own "created at A_CONTACTER" record milliseconds after the
 *  submission, and moving a lead back to A_CONTACTER is not handling it. */
const isHumanStageChange = (c: StageChange) => c.source !== "SYSTEM" && c.toStage !== "A_CONTACTER";

/** A submission is "touched" once, after it, a rep logged an activity, completed a non-VIGIE task,
 *  or moved the opportunity to another stage (e.g. ENCAISSE after a self-serve conversion). */
export function isLeadTouched(e: TouchEvidence): boolean {
  const since = e.submittedAt.getTime();
  const hasActivity = e.activities.some((a) => a.userId !== null && a.createdAt.getTime() > since);
  if (hasActivity) return true;
  if ((e.stageChanges ?? []).some((c) => isHumanStageChange(c) && c.createdAt.getTime() > since)) return true;
  return e.tasks.some((t) => t.doneAt !== null && t.doneAt.getTime() > since && !(t.requestKey ?? "").startsWith(VIGIE_KEY_PREFIX));
}

export type LeadDecision = {
  remind: boolean;
  escalate: boolean;
  minutesLate: number;
  hoursUntouched: number;
};

export function decideLeadAction(input: {
  createdAt: Date;
  touched: boolean;
  now: Date;
  slaMinutes: number;
  escalateHours: number;
  hasAdmin: boolean;
}): LeadDecision {
  const hoursUntouched = Math.max(0, Math.floor((input.now.getTime() - input.createdAt.getTime()) / HOUR_MS));
  if (input.touched) return { remind: false, escalate: false, minutesLate: 0, hoursUntouched };
  const deadline = addBusinessMinutes(input.createdAt, input.slaMinutes);
  const remind = input.now.getTime() > deadline.getTime();
  const minutesLate = remind ? Math.max(1, Math.floor((input.now.getTime() - deadline.getTime()) / MINUTE_MS)) : 0;
  const escalate = input.hasAdmin && input.now.getTime() > input.createdAt.getTime() + input.escalateHours * HOUR_MS;
  return { remind, escalate, minutesLate, hoursUntouched };
}

export type DmState = {
  resolvedAt: Date | null;
  waitingAt: Date | null;
  lastInboundAt: Date | null;
  lastMessageAt: Date;
};

/** "À traiter" with an unanswered incoming message still inside Meta's reply window. */
export function isDmAwaitingReply(c: DmState, now: Date): boolean {
  if (c.resolvedAt !== null || c.waitingAt !== null || c.lastInboundAt === null) return false;
  if (c.lastInboundAt.getTime() < now.getTime() - DM_REPLY_WINDOW_HOURS * HOUR_MS) return false;
  return c.lastInboundAt.getTime() >= c.lastMessageAt.getTime();
}

export function decideDmOverdue(
  c: DmState,
  now: Date,
  slaMinutes: number,
): { overdue: boolean; minutesLate: number } {
  if (!isDmAwaitingReply(c, now) || c.lastInboundAt === null) return { overdue: false, minutesLate: 0 };
  const deadline = addBusinessMinutes(c.lastInboundAt, slaMinutes);
  if (now.getTime() <= deadline.getTime()) return { overdue: false, minutesLate: 0 };
  return { overdue: true, minutesLate: Math.max(1, Math.floor((now.getTime() - deadline.getTime()) / MINUTE_MS)) };
}

/** Shared Glaura inboxes (WhatsApp, main IG account) are admin-only: never route them to a salon owner. */
export function resolveDmAssigneeId(input: {
  channel: string;
  ownerUserId: string | null;
  adminId: string | null;
}): string | null {
  if (input.channel === "whatsapp") return input.adminId;
  return input.ownerUserId ?? input.adminId;
}

/** A website lead can be re-submitted: the route updates the salon in place and stamps
 *  lastInboundLeadAt on every submission. createdAt is only a fallback for unstamped rows. */
export function leadSubmissionAt(createdAt: Date, lastInboundLeadAt: Date | null): Date {
  return lastInboundLeadAt ?? createdAt;
}

export function isDmReplyWindowExpired(lastInboundAt: Date | null, now: Date): boolean {
  return lastInboundAt === null || lastInboundAt.getTime() < now.getTime() - DM_REPLY_WINDOW_HOURS * HOUR_MS;
}

export type LeadTaskKind = "remind" | "escalate";

export function leadTaskKey(salonId: string, submittedAt: Date, kind: LeadTaskKind): string {
  return `${LEAD_KEY_PREFIX}${salonId}:${submittedAt.getTime()}:${kind}`;
}

/** Parses `vigie-lead:{salon}:{ms}:{kind}`; legacy `vigie-lead:{salon}:{kind}` keys yield submittedAtMs null. */
export function parseLeadTaskKey(key: string | null | undefined): { salonId: string; submittedAtMs: number | null; kind: LeadTaskKind } | null {
  if (!key || !key.startsWith(LEAD_KEY_PREFIX)) return null;
  const parts = key.slice(LEAD_KEY_PREFIX.length).split(":");
  const kind = parts[parts.length - 1];
  if (kind !== "remind" && kind !== "escalate") return null;
  if (parts.length === 2) return { salonId: parts[0], submittedAtMs: null, kind };
  if (parts.length !== 3 || !/^\d+$/.test(parts[1])) return null;
  return { salonId: parts[0], submittedAtMs: Number(parts[1]), kind };
}

export function dmTaskKey(conversationId: string, lastInboundAt: Date): string {
  return `${DM_KEY_PREFIX}${conversationId}:${lastInboundAt.getTime()}`;
}

export function excerpt(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export function inboxLink(channel: string, conversationId: string): string {
  const base = channel === "whatsapp" ? "/whatsapp" : "/instagram";
  return `${base}?view=all&conversation=${encodeURIComponent(conversationId)}`;
}

export function channelLabel(channel: string): string {
  return channel === "whatsapp" ? "WhatsApp" : "Instagram";
}

export function dmDisplayName(input: {
  channel: string;
  username: string | null;
  phone: string | null;
  salonName: string | null;
}): string {
  const primary = input.channel === "whatsapp" ? input.phone : input.username ? `@${input.username}` : null;
  return primary ?? input.salonName ?? "contact inconnu";
}

export function shouldAutoCloseLeadTask(input: { touched: boolean; salonArchived: boolean }): boolean {
  return input.touched || input.salonArchived;
}

export type LeadSalonState = {
  createdAt: Date;
  lastInboundLeadAt: Date | null;
  archivedAt: Date | null;
  activities: ReadonlyArray<{ userId: string | null; createdAt: Date }>;
  tasks: ReadonlyArray<{ doneAt: Date | null; requestKey: string | null }>;
  opportunities?: ReadonlyArray<{ id: string; stage: string; transitions?: ReadonlyArray<StageChange> }>;
};

function touchedSince(salon: LeadSalonState, submittedAt: Date): boolean {
  const stageChanges = (salon.opportunities ?? []).flatMap((o) => o.transitions ?? []);
  return isLeadTouched({ submittedAt, activities: salon.activities, tasks: salon.tasks, stageChanges });
}

/** Outcome to stamp when an open vigie-lead task should close, or null to keep it. */
export function leadTaskCloseOutcome(key: string | null | undefined, salon: LeadSalonState | null): string | null {
  if (!salon) return AUTO_CLOSE_OUTCOME;
  const parsed = parseLeadTaskKey(key);
  const current = leadSubmissionAt(salon.createdAt, salon.lastInboundLeadAt);
  const taskSubmittedAt = parsed?.submittedAtMs != null ? new Date(parsed.submittedAtMs) : null;
  const archived = salon.archivedAt !== null;
  if (taskSubmittedAt && shouldAutoCloseLeadTask({ touched: touchedSince(salon, taskSubmittedAt), salonArchived: archived })) {
    return AUTO_CLOSE_OUTCOME;
  }
  if (archived) return AUTO_CLOSE_OUTCOME;
  if (!taskSubmittedAt || taskSubmittedAt.getTime() !== current.getTime()) return LEAD_SUPERSEDED_OUTCOME;
  return null;
}

/** A pending reassign suggestion is stale once its lead is touched/archived/gone or a newer submission arrived. */
export function shouldExpireLeadSuggestion(input: { suggestionCreatedAt: Date; salon: LeadSalonState | null }): boolean {
  const { salon } = input;
  if (!salon) return true;
  const current = leadSubmissionAt(salon.createdAt, salon.lastInboundLeadAt);
  return (
    shouldAutoCloseLeadTask({ touched: touchedSince(salon, current), salonArchived: salon.archivedAt !== null }) ||
    input.suggestionCreatedAt.getTime() < current.getTime()
  );
}

/** Closes a DM task when the conversation is handled, answered, gone — or when a newer inbound
 *  message superseded it (that message gets its own task, keyed on its own timestamp). */
export function shouldAutoCloseDmTask(
  conv: (Omit<DmState, "lastInboundAt"> & { id: string; lastInboundAt: Date | null }) | null,
  taskKey?: string | null,
): boolean {
  if (!conv) return true;
  if (conv.resolvedAt !== null || conv.waitingAt !== null) return true;
  if (conv.lastInboundAt === null || conv.lastMessageAt.getTime() > conv.lastInboundAt.getTime()) return true;
  return taskKey != null && taskKey !== dmTaskKey(conv.id, conv.lastInboundAt);
}

/** Outcome to stamp when a DM task should close, or null to keep it open. */
export function dmTaskCloseOutcome(
  conv: Parameters<typeof shouldAutoCloseDmTask>[0],
  taskKey: string | null | undefined,
  now: Date,
): string | null {
  if (shouldAutoCloseDmTask(conv, taskKey)) return AUTO_CLOSE_OUTCOME;
  if (conv && isDmReplyWindowExpired(conv.lastInboundAt, now)) return DM_EXPIRED_OUTCOME;
  return null;
}

const parisFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  dateStyle: "short",
  timeStyle: "short",
});

const parisDate = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short" });

export function formatParis(d: Date): string {
  return parisFormat.format(d);
}

export function buildLeadReminderContext(input: {
  salonId: string;
  submittedAt: Date;
  salonCreatedAt: Date;
  pipelineStage: string | null;
  phone: string | null;
  contactName: string | null;
  contactEmail: string | null;
  minutesLate: number;
}): string {
  const contact = [input.contactName, input.phone, input.contactEmail].filter(Boolean).join(" · ");
  const knownSince = input.submittedAt.getTime() - input.salonCreatedAt.getTime() > HOUR_MS;
  return [
    `Lead reçu via le site le ${formatParis(input.submittedAt)} (heure de Paris), aucun contact enregistré depuis.`,
    input.pipelineStage ? `Nouvelle demande de rappel — déjà dans le pipeline (stade : ${input.pipelineStage})` : null,
    knownSince ? `Salon connu depuis le ${parisDate.format(input.salonCreatedAt)}` : null,
    contact ? `Contact : ${contact}` : "Contact : non renseigné sur la fiche.",
    `Délai de rappel dépassé de ${input.minutesLate} min.`,
    `Fiche : /salons/${input.salonId}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

type VigieConfig = Awaited<ReturnType<typeof loadVigieConfig>>;

/** Closure-owned task budget: the counter is private, callers only ask for a slot. */
function createBudget(limit: number) {
  let used = 0;
  let capped = false;
  return {
    take(): boolean {
      if (used >= limit) {
        capped = true;
        return false;
      }
      used += 1;
      return true;
    },
    wasCapped: () => capped,
  };
}
type Budget = ReturnType<typeof createBudget>;

type NewTask = {
  requestKey: string;
  title: string;
  context: string;
  assignedToId: string;
  dueAt: Date;
  salonId?: string | null;
  instagramConversationId?: string | null;
};

async function createTaskIfAbsent(budget: Budget, data: NewTask): Promise<boolean> {
  const existing = await prisma.salesTask.findUnique({ where: { requestKey: data.requestKey }, select: { id: true } });
  if (existing || !budget.take()) return false;
  await prisma.salesTask.upsert({ where: { requestKey: data.requestKey }, create: data, update: {} });
  return true;
}

const TOUCH_SELECT = {
  createdAt: true,
  lastInboundLeadAt: true,
  archivedAt: true,
  activities: { where: { userId: { not: null } }, orderBy: { createdAt: "desc" as const }, take: 1, select: { userId: true, createdAt: true } },
  tasks: { where: { doneAt: { not: null } }, orderBy: { doneAt: "desc" as const }, select: { doneAt: true, requestKey: true }, take: 50 },
  opportunities: {
    select: {
      id: true,
      stage: true,
      transitions: {
        where: { source: { not: "SYSTEM" } },
        orderBy: { createdAt: "desc" as const },
        select: { toStage: true, source: true, createdAt: true },
        take: 10,
      },
    },
    orderBy: { updatedAt: "desc" as const },
    take: 5,
  },
};

type LeadSalon = LeadSalonState & {
  id: string;
  name: string;
  phone: string | null;
  contactName: string | null;
  contactEmail: string | null;
  assignedToId: string | null;
  assignedTo: { name: string | null; email: string } | null;
};

async function loadCandidateLeads(now: Date): Promise<LeadSalon[]> {
  const since = new Date(now.getTime() - LEAD_LOOKBACK_DAYS * DAY_MS);
  return prisma.salon.findMany({
    where: { archivedAt: null, lastInboundLeadAt: { gte: since } },
    select: {
      ...TOUCH_SELECT,
      id: true,
      name: true,
      phone: true,
      contactName: true,
      contactEmail: true,
      assignedToId: true,
      assignedTo: { select: { name: true, email: true } },
    },
  });
}

function leadContext(salon: LeadSalon, submittedAt: Date, minutesLate: number): string {
  const pipelineStage = (salon.opportunities ?? []).find((o) => o.stage !== "A_CONTACTER")?.stage ?? null;
  return buildLeadReminderContext({
    salonId: salon.id,
    submittedAt,
    salonCreatedAt: salon.createdAt,
    pipelineStage,
    phone: salon.phone,
    contactName: salon.contactName,
    contactEmail: salon.contactEmail,
    minutesLate,
  });
}

async function remindLead(salon: LeadSalon, submittedAt: Date, d: LeadDecision, repId: string, now: Date, budget: Budget) {
  await createTaskIfAbsent(budget, {
    requestKey: leadTaskKey(salon.id, submittedAt, "remind"),
    title: `📞 Lead entrant à rappeler · ${salon.name}`,
    context: leadContext(salon, submittedAt, d.minutesLate),
    assignedToId: repId,
    dueAt: now,
    salonId: salon.id,
  });
}

async function proposeReassign(salon: LeadSalon, adminId: string, submittedAt: Date, hoursUntouched: number): Promise<boolean> {
  const existing = await prisma.agentSuggestion.findFirst({
    where: {
      agent: "VIGIE",
      kind: "LEAD_REASSIGN",
      salonId: salon.id,
      OR: [{ status: "PENDING" }, { createdAt: { gte: submittedAt } }],
    },
    select: { id: true },
  });
  if (existing) return false;
  const opp = (salon.opportunities ?? []).find((o) => o.stage === "A_CONTACTER") ?? salon.opportunities?.[0];
  await prisma.agentSuggestion.create({
    data: {
      agent: "VIGIE",
      kind: "LEAD_REASSIGN",
      targetType: "SALON",
      targetId: salon.id,
      salonId: salon.id,
      opportunityId: opp?.id ?? null,
      assignedToId: adminId,
      title: `Réassigner le lead · ${salon.name}`,
      proposedPayload: {
        fromUserId: salon.assignedToId,
        reason: `Lead entrant non traité depuis ${hoursUntouched} h`,
        hoursUntouched,
        submittedAt: submittedAt.toISOString(),
      } as unknown as Prisma.InputJsonValue,
      generationReport: {
        actionsTaken: ["Détection d’un lead entrant sans contact (VIGIE)", "Création d’une tâche d’escalade pour l’admin"],
        assumptions: ["Aucune activité commerciale ni tâche terminée enregistrée depuis la dernière demande du lead"],
        toVerify: ["Le lead a-t-il été contacté hors CRM (téléphone personnel, WhatsApp) ?", "Disponibilité du nouveau responsable"],
        sources: ["Lead site web (Salon)", "Activités", "Tâches commerciales"],
      } as unknown as Prisma.InputJsonValue,
    },
  });
  return true;
}

async function escalateLead(
  salon: LeadSalon,
  submittedAt: Date,
  d: LeadDecision,
  adminId: string,
  now: Date,
  budget: Budget,
): Promise<{ escalated: boolean; suggested: boolean }> {
  const owner = salon.assignedTo ? (salon.assignedTo.name ?? salon.assignedTo.email) : "aucun";
  const escalated = await createTaskIfAbsent(budget, {
    requestKey: leadTaskKey(salon.id, submittedAt, "escalate"),
    title: `🚨 Lead entrant non traité depuis ${d.hoursUntouched} h · ${salon.name}`,
    context: `${leadContext(salon, submittedAt, d.minutesLate)}\nResponsable actuel : ${owner}. Une suggestion de réassignation est disponible dans /suggestions.`,
    assignedToId: adminId,
    dueAt: now,
    salonId: salon.id,
  });
  const suggested = await proposeReassign(salon, adminId, submittedAt, d.hoursUntouched);
  return { escalated, suggested };
}

async function handleLead(salon: LeadSalon, now: Date, cfg: VigieConfig, adminId: string | null, budget: Budget) {
  const submittedAt = leadSubmissionAt(salon.createdAt, salon.lastInboundLeadAt);
  const d = decideLeadAction({
    createdAt: submittedAt,
    touched: isLeadTouched({ submittedAt, activities: salon.activities, tasks: salon.tasks }),
    now,
    slaMinutes: cfg.leadSlaMinutes,
    escalateHours: cfg.escalateHours,
    hasAdmin: adminId !== null,
  });
  const repId = salon.assignedToId ?? adminId;
  if (d.remind && repId) await remindLead(salon, submittedAt, d, repId, now, budget);
  const esc = d.escalate && adminId ? await escalateLead(salon, submittedAt, d, adminId, now, budget) : null;
  return { overdue: d.remind, escalated: esc?.escalated ?? false, suggested: esc?.suggested ?? false };
}

async function sweepCallbackLeads(now: Date, cfg: VigieConfig, adminId: string | null, budget: Budget) {
  const salons = await loadCandidateLeads(now);
  let callbackOverdue = 0;
  let escalated = 0;
  let suggestionsCreated = 0;
  for (const salon of salons) {
    try {
      const r = await handleLead(salon, now, cfg, adminId, budget);
      callbackOverdue += r.overdue ? 1 : 0;
      escalated += r.escalated ? 1 : 0;
      suggestionsCreated += r.suggested ? 1 : 0;
    } catch (err) {
      console.error(`${LOG} callback lead ${salon.id} failed`, err);
    }
  }
  return { callbackOverdue, escalated, suggestionsCreated };
}

type DmConversation = DmState & {
  id: string;
  channel: string;
  username: string | null;
  phone: string | null;
  ownerUserId: string | null;
  salon: { id: string; name: string } | null;
};

function dmContext(conv: DmConversation, inboundAt: Date, minutesLate: number, lastText: string | null): string {
  return [
    `Message ${channelLabel(conv.channel)} reçu le ${formatParis(inboundAt)} (heure de Paris), sans réponse. Délai dépassé de ${minutesLate} min.`,
    lastText ? `Dernier message : « ${excerpt(lastText)} »` : null,
    `Répondre : ${inboxLink(conv.channel, conv.id)}`,
    conv.salon ? `Fiche : /salons/${conv.salon.id}` : null,
    "Fenêtre de réponse Meta : 24 h après le dernier message reçu.",
  ]
    .filter(Boolean)
    .join("\n");
}

async function handleDm(conv: DmConversation, now: Date, cfg: VigieConfig, adminId: string | null, budget: Budget): Promise<boolean> {
  const { overdue, minutesLate } = decideDmOverdue(conv, now, cfg.dmSlaMinutes);
  if (!overdue || conv.lastInboundAt === null) return false;
  const assignedToId = resolveDmAssigneeId({ channel: conv.channel, ownerUserId: conv.ownerUserId, adminId });
  if (!assignedToId) return true;
  const requestKey = dmTaskKey(conv.id, conv.lastInboundAt);
  if (await prisma.salesTask.findUnique({ where: { requestKey }, select: { id: true } })) return true;
  const latest = await prisma.instagramMessage.findFirst({
    where: { conversationId: conv.id, incoming: true },
    orderBy: { sentAt: "desc" },
    select: { text: true },
  });
  const who = dmDisplayName({ channel: conv.channel, username: conv.username, phone: conv.phone, salonName: conv.salon?.name ?? null });
  await createTaskIfAbsent(budget, {
    requestKey,
    title: `💬 Message ${channelLabel(conv.channel)} sans réponse · ${who}`,
    context: dmContext(conv, conv.lastInboundAt, minutesLate, latest?.text ?? null),
    assignedToId,
    dueAt: now,
    salonId: conv.salon?.id ?? null,
    instagramConversationId: conv.id,
  });
  return true;
}

async function sweepDms(now: Date, cfg: VigieConfig, adminId: string | null, budget: Budget) {
  const windowStart = new Date(now.getTime() - DM_REPLY_WINDOW_HOURS * HOUR_MS);
  const conversations = await prisma.instagramConversation.findMany({
    where: { resolvedAt: null, waitingAt: null, lastInboundAt: { not: null, gte: windowStart } },
    select: {
      id: true,
      channel: true,
      username: true,
      phone: true,
      ownerUserId: true,
      resolvedAt: true,
      waitingAt: true,
      lastInboundAt: true,
      lastMessageAt: true,
      salon: { select: { id: true, name: true } },
    },
    take: 500,
  });
  let dmOverdue = 0;
  for (const conv of conversations) {
    try {
      dmOverdue += (await handleDm(conv, now, cfg, adminId, budget)) ? 1 : 0;
    } catch (err) {
      console.error(`${LOG} dm ${conv.id} failed`, err);
    }
  }
  return { dmOverdue };
}

// ---------------------------------------------------------------------------
// Auto-close / expiry
// ---------------------------------------------------------------------------

async function closeTask(id: string, now: Date, outcome: string): Promise<boolean> {
  const res = await prisma.salesTask.updateMany({ where: { id, doneAt: null }, data: { doneAt: now, outcome } });
  return res.count > 0;
}

const uniqueIds = (ids: ReadonlyArray<string | null>): string[] => [...new Set(ids.filter((s): s is string => !!s))];

async function loadTouchSalons(ids: string[]): Promise<Map<string, LeadSalonState>> {
  if (ids.length === 0) return new Map();
  const salons = await prisma.salon.findMany({ where: { id: { in: ids } }, select: { ...TOUCH_SELECT, id: true } });
  return new Map(salons.map((s) => [s.id, s]));
}

async function closeLeadTasks(now: Date): Promise<{ closed: number; expired: number }> {
  const tasks = await prisma.salesTask.findMany({
    where: { doneAt: null, requestKey: { startsWith: LEAD_KEY_PREFIX } },
    select: { id: true, salonId: true, requestKey: true },
    take: 500,
  });
  const suggestions = await prisma.agentSuggestion.findMany({
    where: { agent: "VIGIE", kind: "LEAD_REASSIGN", status: "PENDING" },
    select: { id: true, salonId: true, createdAt: true },
    take: 500,
  });
  const salons = await loadTouchSalons(uniqueIds([...tasks.map((t) => t.salonId), ...suggestions.map((s) => s.salonId)]));
  const lookup = (salonId: string | null) => (salonId ? (salons.get(salonId) ?? null) : null);

  let closed = 0;
  for (const task of tasks) {
    const outcome = leadTaskCloseOutcome(task.requestKey, lookup(task.salonId));
    if (!outcome) continue;
    try {
      closed += (await closeTask(task.id, now, outcome)) ? 1 : 0;
    } catch (err) {
      console.error(`${LOG} auto-close lead task ${task.id} failed`, err);
    }
  }
  const stale = suggestions.filter((s) => shouldExpireLeadSuggestion({ suggestionCreatedAt: s.createdAt, salon: lookup(s.salonId) }));
  return { closed, expired: await expireSuggestions(stale, now) };
}

async function expireSuggestions(suggestions: { id: string }[], now: Date): Promise<number> {
  let expired = 0;
  for (const sg of suggestions) {
    try {
      const res = await prisma.agentSuggestion.updateMany({
        where: { id: sg.id, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewedAt: now,
          reviewedById: null,
          appliedPayload: { autoExpired: true, reason: "Lead traité, archivé ou remplacé par une nouvelle demande (VIGIE)" },
        },
      });
      expired += res.count;
    } catch (err) {
      console.error(`${LOG} expire suggestion ${sg.id} failed`, err);
    }
  }
  return expired;
}

async function closeDmTasks(now: Date): Promise<number> {
  const tasks = await prisma.salesTask.findMany({
    where: { doneAt: null, requestKey: { startsWith: DM_KEY_PREFIX } },
    select: { id: true, requestKey: true, instagramConversationId: true },
    take: 500,
  });
  const convIds = uniqueIds(tasks.map((t) => t.instagramConversationId));
  const convs = convIds.length
    ? await prisma.instagramConversation.findMany({
        where: { id: { in: convIds } },
        select: { id: true, resolvedAt: true, waitingAt: true, lastInboundAt: true, lastMessageAt: true },
      })
    : [];
  const byId = new Map(convs.map((c) => [c.id, c]));
  let closed = 0;
  for (const task of tasks) {
    try {
      const conv = task.instagramConversationId ? (byId.get(task.instagramConversationId) ?? null) : null;
      const outcome = dmTaskCloseOutcome(conv, task.requestKey, now);
      if (outcome && (await closeTask(task.id, now, outcome))) closed++;
    } catch (err) {
      console.error(`${LOG} auto-close dm task ${task.id} failed`, err);
    }
  }
  return closed;
}

async function autoClose(now: Date): Promise<{ tasksAutoClosed: number; suggestionsExpired: number }> {
  const leads = await closeLeadTasks(now).catch((err) => {
    console.error(`${LOG} auto-close leads failed`, err);
    return { closed: 0, expired: 0 };
  });
  const dm = await closeDmTasks(now).catch((err) => {
    console.error(`${LOG} auto-close dms failed`, err);
    return 0;
  });
  return { tasksAutoClosed: leads.closed + dm, suggestionsExpired: leads.expired };
}

export async function runVigieLeadSweep(now = new Date()): Promise<VigieLeadSweepResult> {
  const empty: VigieLeadSweepResult = {
    callbackOverdue: 0,
    dmOverdue: 0,
    escalated: 0,
    suggestionsCreated: 0,
    suggestionsExpired: 0,
    tasksAutoClosed: 0,
  };
  const cfg = await loadVigieConfig();
  if (!cfg.enabled) return { ...empty, skippedReason: "disabled" };

  const adminId = await resolveVigieAdminId(cfg.billingAssigneeId);
  if (!adminId) console.warn(`${LOG} no active admin: reminders only, escalations skipped`);

  // Close first so resolved items never count toward the creation cap.
  const closed = await autoClose(now);

  const budget = createBudget(MAX_NEW_TASKS_PER_SWEEP);
  const leads = await sweepCallbackLeads(now, cfg, adminId, budget).catch((err) => {
    console.error(`${LOG} callback sweep failed`, err);
    return { callbackOverdue: 0, escalated: 0, suggestionsCreated: 0 };
  });
  const dms = await sweepDms(now, cfg, adminId, budget).catch((err) => {
    console.error(`${LOG} dm sweep failed`, err);
    return { dmOverdue: 0 };
  });
  if (budget.wasCapped()) console.warn(`${LOG} new task cap (${MAX_NEW_TASKS_PER_SWEEP}) reached, remaining items deferred to next sweep`);

  return { ...leads, ...dms, ...closed };
}
