import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { loadVigieConfig, resolveVigieAdminId } from "./assignees";
import { addBusinessMinutes } from "./business-hours";

export const LEAD_LOOKBACK_DAYS = 14;
export const DM_REPLY_WINDOW_HOURS = 24;
export const MAX_NEW_TASKS_PER_SWEEP = 50;
export const AUTO_CLOSE_OUTCOME = "Résolu automatiquement (VIGIE)";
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

export type TouchEvidence = {
  salonCreatedAt: Date;
  activities: ReadonlyArray<{ userId: string | null; createdAt: Date }>;
  tasks: ReadonlyArray<{ doneAt: Date | null; requestKey: string | null }>;
};

/** A lead is "touched" once a human logged an activity or completed a (non-VIGIE) task on it. */
export function isLeadTouched(e: TouchEvidence): boolean {
  const hasActivity = e.activities.some((a) => a.userId !== null && a.createdAt.getTime() > e.salonCreatedAt.getTime());
  if (hasActivity) return true;
  return e.tasks.some((t) => t.doneAt !== null && !(t.requestKey ?? "").startsWith(VIGIE_KEY_PREFIX));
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

export function leadTaskKey(salonId: string, kind: "remind" | "escalate"): string {
  return `${LEAD_KEY_PREFIX}${salonId}:${kind}`;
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

export function shouldAutoCloseLeadTask(input: { touched: boolean; hasContactStageOpp: boolean; salonArchived: boolean }): boolean {
  return input.touched || !input.hasContactStageOpp || input.salonArchived;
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

export function formatParis(d: Date): string {
  return parisFormat.format(d);
}

export function buildLeadReminderContext(input: {
  salonId: string;
  createdAt: Date;
  phone: string | null;
  contactName: string | null;
  contactEmail: string | null;
  minutesLate: number;
}): string {
  const contact = [input.contactName, input.phone, input.contactEmail].filter(Boolean).join(" · ");
  return [
    `Lead reçu via le site le ${formatParis(input.createdAt)} (heure de Paris), aucun contact enregistré depuis.`,
    contact ? `Contact : ${contact}` : "Contact : non renseigné sur la fiche.",
    `Délai de rappel dépassé de ${input.minutesLate} min.`,
    `Fiche : /salons/${input.salonId}`,
  ].join("\n");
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
  opportunities: { where: { stage: "A_CONTACTER" as const }, select: { id: true }, take: 1 },
  activities: { where: { userId: { not: null } }, orderBy: { createdAt: "desc" as const }, take: 1, select: { userId: true, createdAt: true } },
  tasks: { where: { doneAt: { not: null } }, select: { doneAt: true, requestKey: true }, take: 50 },
};

type TouchSalon = {
  createdAt: Date;
  lastInboundLeadAt: Date | null;
  archivedAt: Date | null;
  opportunities: { id: string }[];
  activities: { userId: string | null; createdAt: Date }[];
  tasks: { doneAt: Date | null; requestKey: string | null }[];
};

function salonTouched(salon: TouchSalon): boolean {
  return isLeadTouched({
    salonCreatedAt: leadSubmissionAt(salon.createdAt, salon.lastInboundLeadAt),
    activities: salon.activities,
    tasks: salon.tasks,
  });
}

function salonShouldCloseLeadWork(salon: TouchSalon): boolean {
  return shouldAutoCloseLeadTask({
    touched: salonTouched(salon),
    hasContactStageOpp: salon.opportunities.length > 0,
    salonArchived: salon.archivedAt !== null,
  });
}

type LeadSalon = TouchSalon & {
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
    where: {
      archivedAt: null,
      lastInboundLeadAt: { gte: since },
      opportunities: { some: { stage: "A_CONTACTER" } },
    },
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
  return buildLeadReminderContext({
    salonId: salon.id,
    createdAt: submittedAt,
    phone: salon.phone,
    contactName: salon.contactName,
    contactEmail: salon.contactEmail,
    minutesLate,
  });
}

async function remindLead(salon: LeadSalon, submittedAt: Date, d: LeadDecision, repId: string, now: Date, budget: Budget) {
  await createTaskIfAbsent(budget, {
    requestKey: leadTaskKey(salon.id, "remind"),
    title: `📞 Lead entrant à rappeler · ${salon.name}`,
    context: leadContext(salon, submittedAt, d.minutesLate),
    assignedToId: repId,
    dueAt: now,
    salonId: salon.id,
  });
}

async function proposeReassign(salon: LeadSalon, adminId: string, hoursUntouched: number, now: Date, cfg: VigieConfig): Promise<boolean> {
  const cutoff = new Date(now.getTime() - cfg.escalateHours * HOUR_MS);
  const recent = await prisma.agentSuggestion.findFirst({
    where: {
      agent: "VIGIE",
      kind: "LEAD_REASSIGN",
      salonId: salon.id,
      OR: [{ status: "PENDING" }, { createdAt: { gte: cutoff } }, { reviewedAt: { gte: cutoff } }],
    },
    select: { id: true },
  });
  if (recent) return false;
  await prisma.agentSuggestion.create({
    data: {
      agent: "VIGIE",
      kind: "LEAD_REASSIGN",
      targetType: "SALON",
      targetId: salon.id,
      salonId: salon.id,
      opportunityId: salon.opportunities[0]?.id ?? null,
      assignedToId: adminId,
      title: `Réassigner le lead · ${salon.name}`,
      proposedPayload: {
        fromUserId: salon.assignedToId,
        reason: `Lead entrant non traité depuis ${hoursUntouched} h`,
        hoursUntouched,
      } as unknown as Prisma.InputJsonValue,
      generationReport: {
        actionsTaken: ["Détection d’un lead entrant sans contact (VIGIE)", "Création d’une tâche d’escalade pour l’admin"],
        assumptions: ["Aucune activité commerciale ni tâche terminée enregistrée depuis la réception du lead"],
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
  cfg: VigieConfig,
  budget: Budget,
): Promise<{ escalated: boolean; suggested: boolean }> {
  const owner = salon.assignedTo ? (salon.assignedTo.name ?? salon.assignedTo.email) : "aucun";
  const escalated = await createTaskIfAbsent(budget, {
    requestKey: leadTaskKey(salon.id, "escalate"),
    title: `🚨 Lead entrant non traité depuis ${d.hoursUntouched} h · ${salon.name}`,
    context: `${leadContext(salon, submittedAt, d.minutesLate)}\nResponsable actuel : ${owner}. Une suggestion de réassignation est disponible dans /suggestions.`,
    assignedToId: adminId,
    dueAt: now,
    salonId: salon.id,
  });
  const suggested = await proposeReassign(salon, adminId, d.hoursUntouched, now, cfg);
  return { escalated, suggested };
}

async function handleLead(salon: LeadSalon, now: Date, cfg: VigieConfig, adminId: string | null, budget: Budget) {
  const submittedAt = leadSubmissionAt(salon.createdAt, salon.lastInboundLeadAt);
  const d = decideLeadAction({
    createdAt: submittedAt,
    touched: salonTouched(salon),
    now,
    slaMinutes: cfg.leadSlaMinutes,
    escalateHours: cfg.escalateHours,
    hasAdmin: adminId !== null,
  });
  const repId = salon.assignedToId ?? adminId;
  if (d.remind && repId) await remindLead(salon, submittedAt, d, repId, now, budget);
  const esc = d.escalate && adminId ? await escalateLead(salon, submittedAt, d, adminId, now, cfg, budget) : null;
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

async function loadTouchSalons(ids: string[]): Promise<Map<string, TouchSalon>> {
  if (ids.length === 0) return new Map();
  const salons = await prisma.salon.findMany({ where: { id: { in: ids } }, select: { ...TOUCH_SELECT, id: true } });
  return new Map(salons.map((s) => [s.id, s]));
}

async function closeLeadTasks(now: Date): Promise<{ closed: number; expired: number }> {
  const tasks = await prisma.salesTask.findMany({
    where: { doneAt: null, requestKey: { startsWith: LEAD_KEY_PREFIX } },
    select: { id: true, salonId: true },
    take: 500,
  });
  const suggestions = await prisma.agentSuggestion.findMany({
    where: { agent: "VIGIE", kind: "LEAD_REASSIGN", status: "PENDING" },
    select: { id: true, salonId: true },
    take: 500,
  });
  const salons = await loadTouchSalons(uniqueIds([...tasks.map((t) => t.salonId), ...suggestions.map((s) => s.salonId)]));
  const shouldClose = (salonId: string | null) => {
    const salon = salonId ? salons.get(salonId) : undefined;
    return salon ? salonShouldCloseLeadWork(salon) : true;
  };

  let closed = 0;
  for (const task of tasks.filter((t) => shouldClose(t.salonId))) {
    try {
      closed += (await closeTask(task.id, now, AUTO_CLOSE_OUTCOME)) ? 1 : 0;
    } catch (err) {
      console.error(`${LOG} auto-close lead task ${task.id} failed`, err);
    }
  }
  const expired = await expireSuggestions(
    suggestions.filter((s) => shouldClose(s.salonId)),
    now,
  );
  return { closed, expired };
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
          appliedPayload: { autoExpired: true, reason: "Lead traité ou sorti de « À contacter » (VIGIE)" },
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
