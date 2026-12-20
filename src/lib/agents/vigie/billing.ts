import { prisma } from "@/lib/db";
import { getDb } from "@/lib/firebase-admin";
import { toMillis } from "@/lib/admin/providers/list-logic";
import { loadVigieConfig, resolveVigieAdminId } from "./assignees";

/**
 * VIGIE billing half (suggest mode): watches failed Stripe subscription payments
 * mirrored in Firestore and keeps one open SalesTask per problem for an admin.
 * It never contacts salons and never touches billing.
 */

export type BillingSeverity = "RESTRICTED" | "PAST_DUE" | "FAILED_RETRYING";

export const BILLING_KEY_PREFIX = "vigie-billing:";
export const BILLING_AUTO_CLOSE_OUTCOME = "Résolu automatiquement : paiement régularisé (VIGIE)";
// "incomplete" is deliberately absent: it means a checkout never completed its first payment
// (abandoned self-serve signup), not a failed renewal — that is a lead problem, not a billing one.
export const PAST_DUE_STATUSES = ["past_due", "unpaid"] as const;
const SETTLED_INVOICE_STATUSES: ReadonlySet<string> = new Set(["paid", "void", "voided"]);

const DAY_MS = 24 * 60 * 60 * 1000;
const FAILURE_LOOKBACK_DAYS = 30;
const RECENT_FAILURE_DAYS = 7;
const SEVERITY_RANK: Record<BillingSeverity, number> = { FAILED_RETRYING: 1, PAST_DUE: 2, RESTRICTED: 3 };
const SEVERITY_MARKER = /^VIGIE:severity=(RESTRICTED|PAST_DUE|FAILED_RETRYING)$/m;

export type BillingFailure = {
  invoiceId: string | null;
  attemptCount: number | null;
  amountCents: number | null;
  failedAt: Date | null;
  nextAttempt: Date | null;
};

export type BillingIssueInput = {
  providerId: string;
  name: string;
  subscriptionStatus: string;
  accountRestricted: boolean;
  restrictedReason: string | null;
  stripeCustomerId: string | null;
  salonId: string | null;
  /** Latest payment failure (null when none known). */
  failure: BillingFailure | null;
  /** `invoices/{invoiceId}.status` of that failure, when known. */
  invoiceStatus: string | null;
  now: Date;
};

export type BillingIssue = {
  severity: BillingSeverity;
  requestKey: string;
  title: string;
  context: string;
  dueAt: Date;
};

export type VigieBillingResult = {
  flagged: number;
  tasksCreated: number;
  tasksUpdated: number;
  tasksAutoClosed: number;
  skippedReason?: string;
};

export function severityRank(severity: BillingSeverity): number {
  return SEVERITY_RANK[severity];
}

export function parseSeverity(context: string | null | undefined): BillingSeverity | null {
  const m = context ? SEVERITY_MARKER.exec(context) : null;
  return m ? (m[1] as BillingSeverity) : null;
}

export function providerIdFromKey(requestKey: string): string | null {
  if (!requestKey.startsWith(BILLING_KEY_PREFIX)) return null;
  return requestKey.slice(BILLING_KEY_PREFIX.length).split(":")[0] || null;
}

const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const parisDate = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatEuros = (cents: number) => eur.format(cents / 100);
export const formatParis = (d: Date) => parisDate.format(d);

function pickSeverity(input: BillingIssueInput): BillingSeverity | null {
  if (input.accountRestricted) return "RESTRICTED";
  if ((PAST_DUE_STATUSES as readonly string[]).includes(input.subscriptionStatus)) return "PAST_DUE";
  const f = input.failure;
  // A failure alone is only trusted when the invoice mirror confirms it is still unsettled: a missing
  // mirror (webhook gap) on an active subscription most likely means Stripe's retry succeeded.
  if (f?.failedAt && input.invoiceStatus && !SETTLED_INVOICE_STATUSES.has(input.invoiceStatus)) {
    const ageMs = input.now.getTime() - f.failedAt.getTime();
    if (ageMs <= RECENT_FAILURE_DAYS * DAY_MS) return "FAILED_RETRYING";
  }
  return null;
}

export function classifyBillingIssue(input: BillingIssueInput): BillingIssue | null {
  const severity = pickSeverity(input);
  if (!severity) return null;

  // A paid invoice's failure is history, not context.
  const failure = input.invoiceStatus && SETTLED_INVOICE_STATUSES.has(input.invoiceStatus) ? null : input.failure;
  const invoiceId = failure?.invoiceId ?? null;
  const keySuffix = invoiceId ?? (input.subscriptionStatus || "restricted");
  const name = input.name || input.providerId;

  const title = severity === "RESTRICTED" ? `⛔ Compte restreint · ${name}` : `💳 Paiement en échec · ${name}`;
  const dueAt = severity === "RESTRICTED" ? input.now : new Date(input.now.getTime() + DAY_MS);

  const lines: string[] = [
    `Statut abonnement : ${input.subscriptionStatus || "inconnu"}`,
  ];
  if (failure?.amountCents != null) lines.push(`Montant : ${formatEuros(failure.amountCents)}`);
  if (failure?.attemptCount != null) lines.push(`Tentative n°${failure.attemptCount}`);
  if (failure) {
    lines.push(
      failure.nextAttempt
        ? `Prochaine tentative Stripe : ${formatParis(failure.nextAttempt)}`
        : "Prochaine tentative Stripe : plus de nouvelle tentative",
    );
  }
  if (input.accountRestricted) {
    lines.push(`Compte restreint${input.restrictedReason ? ` : ${input.restrictedReason}` : ""}`);
  }
  if (input.stripeCustomerId) lines.push(`Stripe : https://dashboard.stripe.com/customers/${input.stripeCustomerId}`);
  if (input.salonId) lines.push(`Fiche CRM : /salons/${input.salonId}`);
  lines.push("Action suggérée : Contacter le salon pour mettre à jour le moyen de paiement");
  lines.push(`VIGIE:severity=${severity}`);

  return {
    severity,
    requestKey: `${BILLING_KEY_PREFIX}${input.providerId}:${keySuffix}`,
    title,
    context: lines.join("\n"),
    dueAt,
  };
}

/** Latest failure per provider (in memory: no orderBy so no composite index is needed). */
export function latestFailureByProvider(
  failures: ReadonlyArray<BillingFailure & { providerId: string }>,
): Map<string, BillingFailure & { providerId: string }> {
  const out = new Map<string, BillingFailure & { providerId: string }>();
  for (const f of failures) {
    const prev = out.get(f.providerId);
    if ((f.failedAt?.getTime() ?? 0) >= (prev?.failedAt?.getTime() ?? -1)) out.set(f.providerId, f);
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const toDate = (v: unknown) => {
  const ms = toMillis(v);
  return ms == null ? null : new Date(ms);
};

type Profile = { name: string; status: string; restricted: boolean; reason: string | null; customerId: string | null };

function toProfile(d: Record<string, unknown>): Profile {
  return {
    name: str(d.companyName) || str(d.name),
    status: str(d.stripeSubscriptionStatus).toLowerCase(),
    restricted: d.accountRestricted === true,
    reason: str(d.accountRestrictedReason) || null,
    customerId: str(d.stripeCustomerId) || null,
  };
}

type Snapshot = {
  profiles: Map<string, Profile>;
  failures: Map<string, BillingFailure & { providerId: string }>;
  invoiceStatus: Map<string, string>;
};

async function readFirestore(now: Date): Promise<Snapshot> {
  const db = getDb();
  const since = new Date(now.getTime() - FAILURE_LOOKBACK_DAYS * DAY_MS);
  const [pastDue, restricted, failureSnap] = await Promise.all([
    db.collection("userProfile").where("stripeSubscriptionStatus", "in", [...PAST_DUE_STATUSES]).get(),
    db.collection("userProfile").where("accountRestricted", "==", true).get(),
    db.collection("paymentFailures").where("failedAt", ">=", since).get(),
  ]);

  const profiles = new Map<string, Profile>();
  for (const doc of [...pastDue.docs, ...restricted.docs]) {
    if (doc.get("isDeleted") === true) continue;
    profiles.set(doc.id, toProfile(doc.data()));
  }

  const failures = latestFailureByProvider(
    failureSnap.docs.flatMap((doc) => {
      const d = doc.data();
      const providerId = str(d.providerId);
      if (!providerId) return [];
      return [{
        providerId,
        invoiceId: str(d.invoiceId) || null,
        attemptCount: num(d.attemptCount),
        amountCents: num(d.amount),
        failedAt: toDate(d.failedAt),
        nextAttempt: toDate(d.nextAttempt),
      }];
    }),
  );

  const invoiceIds = [...new Set([...failures.values()].map((f) => f.invoiceId).filter((x): x is string => !!x))];
  const invoiceStatus = new Map<string, string>();
  if (invoiceIds.length) {
    const docs = await db.getAll(...invoiceIds.map((id) => db.collection("invoices").doc(id)));
    for (const doc of docs) if (doc.exists) invoiceStatus.set(doc.id, str(doc.get("status")));
  }

  // Failure-only providers (not flagged by profile) still need their profile for name/customer.
  const missing = [...failures.keys()].filter((id) => !profiles.has(id));
  if (missing.length) {
    const docs = await db.getAll(...missing.map((id) => db.collection("userProfile").doc(id)));
    for (const doc of docs) {
      if (doc.exists && doc.get("isDeleted") !== true) profiles.set(doc.id, toProfile(doc.data() ?? {}));
    }
  }
  return { profiles, failures, invoiceStatus };
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function runVigieBillingSweep(now = new Date()): Promise<VigieBillingResult> {
  const result: VigieBillingResult = { flagged: 0, tasksCreated: 0, tasksUpdated: 0, tasksAutoClosed: 0 };

  const config = await loadVigieConfig();
  if (!config.enabled) return { ...result, skippedReason: "disabled" };
  const adminId = await resolveVigieAdminId(config.billingAssigneeId);
  if (!adminId) return { ...result, skippedReason: "no_admin" };

  let snapshot: Snapshot;
  try {
    snapshot = await readFirestore(now);
  } catch (err) {
    console.error("[VIGIE billing] Firestore read failed", describeError(err));
    return { ...result, skippedReason: "firestore_error" };
  }

  const salons = await prisma.salon.findMany({
    where: { providerId: { in: [...snapshot.profiles.keys()] } },
    select: { id: true, name: true, providerId: true },
  });
  const salonByProvider = new Map(salons.flatMap((s) => (s.providerId ? [[s.providerId, s] as const] : [])));

  const flaggedProviders = new Set<string>();
  const activeKeys = new Set<string>();
  const erroredProviders = new Set<string>();

  for (const [providerId, profile] of snapshot.profiles) {
    try {
      const failure = snapshot.failures.get(providerId) ?? null;
      const salon = salonByProvider.get(providerId) ?? null;
      const issue = classifyBillingIssue({
        providerId,
        name: profile.name || salon?.name || "",
        subscriptionStatus: profile.status,
        accountRestricted: profile.restricted,
        restrictedReason: profile.reason,
        stripeCustomerId: profile.customerId,
        salonId: salon?.id ?? null,
        failure,
        invoiceStatus: failure?.invoiceId ? (snapshot.invoiceStatus.get(failure.invoiceId) ?? null) : null,
        now,
      });
      if (!issue) continue;
      flaggedProviders.add(providerId);
      activeKeys.add(issue.requestKey);
      const outcome = await persistIssue(issue, adminId, salon?.id ?? null);
      if (outcome === "created") result.tasksCreated += 1;
      if (outcome === "updated") result.tasksUpdated += 1;
    } catch (err) {
      erroredProviders.add(providerId);
      console.error(`[VIGIE billing] provider ${providerId} failed`, describeError(err));
    }
  }
  result.flagged = flaggedProviders.size;

  try {
    result.tasksAutoClosed = await autoCloseResolved(activeKeys, erroredProviders, now);
  } catch (err) {
    console.error("[VIGIE billing] auto-close failed", describeError(err));
  }
  return result;
}

async function persistIssue(
  issue: BillingIssue,
  adminId: string,
  salonId: string | null,
): Promise<"created" | "updated" | "unchanged"> {
  const existing = await prisma.salesTask.findUnique({
    where: { requestKey: issue.requestKey },
    select: { id: true, title: true, context: true, doneAt: true },
  });
  if (!existing) {
    await prisma.salesTask.create({
      data: {
        requestKey: issue.requestKey,
        title: issue.title,
        context: issue.context,
        dueAt: issue.dueAt,
        assignedToId: adminId,
        salonId,
      },
    });
    return "created";
  }

  const previous = parseSeverity(existing.context);
  const escalated = previous == null || severityRank(issue.severity) > severityRank(previous);
  const reopen = existing.doneAt != null && escalated;
  // A task an admin closed stays closed unless the problem got worse.
  if (existing.doneAt != null && !reopen) return "unchanged";

  const changed = existing.title !== issue.title || existing.context !== issue.context;
  if (!changed && !reopen) return "unchanged";

  await prisma.salesTask.update({
    where: { id: existing.id },
    data: {
      title: issue.title,
      context: issue.context,
      ...(reopen ? { doneAt: null, outcome: null, dueAt: issue.dueAt } : {}),
    },
  });
  return "updated";
}

/** Closes open VIGIE billing tasks whose key is no longer active — the provider is fine again, or
 *  its issue moved to a new key (e.g. a status-keyed task superseded by an invoice-keyed one). */
async function autoCloseResolved(
  activeKeys: ReadonlySet<string>,
  errored: ReadonlySet<string>,
  now: Date,
): Promise<number> {
  const open = await prisma.salesTask.findMany({
    where: { doneAt: null, requestKey: { startsWith: BILLING_KEY_PREFIX } },
    select: { id: true, requestKey: true },
  });
  const ids = open
    .filter((t) => {
      if (!t.requestKey || activeKeys.has(t.requestKey)) return false;
      const providerId = providerIdFromKey(t.requestKey);
      return providerId != null && !errored.has(providerId);
    })
    .map((t) => t.id);
  if (!ids.length) return 0;
  const res = await prisma.salesTask.updateMany({
    where: { id: { in: ids }, doneAt: null },
    data: { doneAt: now, outcome: BILLING_AUTO_CLOSE_OUTCOME },
  });
  return res.count;
}
