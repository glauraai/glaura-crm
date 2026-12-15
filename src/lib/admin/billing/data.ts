import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { prisma } from "@/lib/db";
import { COMMISSION_COLLECTION, COMMISSION_DOC_ID, readCommissionRates } from "./commission";
import { summarizeSubscriptions, toSubscriptionRow } from "./subscriptions-logic";

/** Same doc resolution as the backend and the Flutter admin: `commission/settings`, else the first doc of the collection. */
export async function loadCommissionConfig(): Promise<{ docId: string; exists: boolean; data: Record<string, unknown> | null }> {
  const col = getDb().collection(COMMISSION_COLLECTION);
  const known = await col.doc(COMMISSION_DOC_ID).get();
  if (known.exists) return { docId: known.id, exists: true, data: known.data() ?? {} };
  const first = await col.limit(1).get();
  return first.empty ? { docId: COMMISSION_DOC_ID, exists: false, data: null } : { docId: first.docs[0].id, exists: true, data: first.docs[0].data() };
}

export async function loadCommissionView() {
  const cfg = await loadCommissionConfig();
  return { docId: cfg.docId, exists: cfg.exists, rates: readCommissionRates(cfg.data) };
}

const FIELDS = [
  "companyName", "name", "isDeleted", "billingExempt", "createdAt", "created_at", "subscriptionPlanCode", "subscriptionPlanName",
  "stripeSubscriptionId", "stripeSubscriptionStatus", "stripeSubscriptionPlanCode", "stripeSubscriptionPlanName", "stripeSubscriptionIsLive",
] as const;

export async function loadSubscriptionsOverview() {
  const snap = await getDb().collection("userProfile").where("userRole", "==", 2).where("initialUserRole", "==", 2).select(...FIELDS).get();
  const rows = snap.docs.filter((d) => d.get("isDeleted") !== true && d.get("stripeSubscriptionId")).map((d) => toSubscriptionRow(d.id, d.data()));
  const names = new Map(rows.map((r) => [r.providerId, r.companyName]));
  const invoices = await prisma.syncedInvoice.findMany({ orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 25 });
  const missing = invoices.filter((i) => !names.has(i.providerId)).map((i) => i.providerId);
  const extra = missing.length
    ? await prisma.salon.findMany({ where: { providerId: { in: missing } }, select: { providerId: true, name: true } })
    : [];
  for (const s of extra) if (s.providerId) names.set(s.providerId, s.name);
  return { summary: summarizeSubscriptions(rows), invoices, names };
}
