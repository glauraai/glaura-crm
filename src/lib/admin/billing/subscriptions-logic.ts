// Subscriptions overview: grouping by plan and MRR estimate. Pure, unit-tested.
import { toMillis } from "../providers/list-logic";

/** Monthly list prices (HT, cents) of the v3 catalogue (goglow-firebase billing/proV3Catalog.js). Other plans have no known price. */
export const PLAN_MONTHLY_HT_CENTS: Record<string, number> = { essentiel_v3: 1490, solo_pro_v3: 3900, salon_v3: 7900 };

export const ACTIVE_STATUSES = ["active", "trialing"] as const;

export type SubscriptionRow = {
  providerId: string;
  companyName: string;
  planCode: string;
  planName: string;
  status: string;
  billingExempt: boolean;
  isLive: boolean | null;
  accountRestricted: boolean;
  restrictedReason: string;
  createdAtMs: number | null;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function toSubscriptionRow(uid: string, d: Record<string, unknown>): SubscriptionRow {
  return {
    providerId: uid,
    companyName: str(d.companyName) || str(d.name),
    planCode: str(d.stripeSubscriptionPlanCode) || str(d.subscriptionPlanCode),
    planName: str(d.stripeSubscriptionPlanName) || str(d.subscriptionPlanName),
    status: str(d.stripeSubscriptionStatus).toLowerCase(),
    billingExempt: d.billingExempt === true,
    isLive: typeof d.stripeSubscriptionIsLive === "boolean" ? d.stripeSubscriptionIsLive : null,
    accountRestricted: d.accountRestricted === true,
    restrictedReason: str(d.accountRestrictedReason),
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
  };
}

/** Plan code without cadence/commitment suffixes (`salon_v3_annual_3x` -> `salon_v3`). */
export function baseCode(code: string): string {
  return code.toLowerCase().replace(/_(annual_\d+x|commitment|yearly|monthly)$/, "");
}

export type SubscriptionBucket = "failing" | "free" | "trialing" | "paying" | "other";

const FAILING_STATUSES = ["past_due", "unpaid"];

/** Exclusive bucket of a subscription. Precedence: failing > free > trialing > paying. Stripe test-mode and dead statuses are "other". */
export function subscriptionBucket(r: SubscriptionRow): SubscriptionBucket {
  if (r.isLive === false) return "other";
  if (FAILING_STATUSES.includes(r.status) || r.accountRestricted) return "failing";
  if (!(ACTIVE_STATUSES as readonly string[]).includes(r.status)) return "other";
  if (r.billingExempt || baseCode(r.planCode) === "free") return "free";
  if (r.status === "trialing") return "trialing";
  if (r.status === "active") return "paying";
  return "other";
}

export type PlanGroup = { planCode: string; planName: string; count: number; trialing: number; priceCents: number | null; mrrCents: number; providers: SubscriptionRow[] };
export type SubscriptionBuckets = { paying: number; failing: number; free: number; freeExempt: number; trialing: number };
export type SubscriptionSummary = { groups: PlanGroup[]; activeCount: number; mrrCents: number; unpricedCount: number; buckets: SubscriptionBuckets; failing: SubscriptionRow[]; free: SubscriptionRow[] };

const byName = (a: SubscriptionRow, b: SubscriptionRow) => a.companyName.localeCompare(b.companyName, "fr");

/**
 * MRR is an ESTIMATE: catalogue list price x paying (status "active", not trialing) subscriptions.
 * Groups, activeCount and MRR cover paying + trialing only (free, exempt, failing and test-mode excluded).
 * Plans without a known catalogue price count towards `unpricedCount` and add 0. Discounts,
 * add-ons (Laura) and annual billing are not modelled.
 */
export function summarizeSubscriptions(rows: SubscriptionRow[]): SubscriptionSummary {
  const tagged = rows.map((r) => ({ r, bucket: subscriptionBucket(r) }));
  const inBucket = (b: SubscriptionBucket) => tagged.filter((t) => t.bucket === b).map((t) => t.r);
  const byPlan = new Map<string, SubscriptionRow[]>();
  for (const r of [...inBucket("paying"), ...inBucket("trialing")]) {
    const key = baseCode(r.planCode) || "inconnu";
    byPlan.set(key, [...(byPlan.get(key) ?? []), r]);
  }
  const groups: PlanGroup[] = [...byPlan.entries()].map(([planCode, providers]) => {
    const priceCents = PLAN_MONTHLY_HT_CENTS[planCode] ?? null;
    const paying = providers.filter((p) => p.status === "active").length;
    return {
      planCode, planName: providers.find((p) => p.planName)?.planName ?? planCode, count: providers.length,
      trialing: providers.length - paying, priceCents, mrrCents: priceCents === null ? 0 : priceCents * paying,
      providers: [...providers].sort(byName),
    };
  }).sort((a, b) => b.count - a.count || a.planCode.localeCompare(b.planCode));
  const free = inBucket("free");
  return {
    groups,
    activeCount: groups.reduce((n, g) => n + g.count, 0),
    mrrCents: groups.reduce((n, g) => n + g.mrrCents, 0),
    unpricedCount: groups.filter((g) => g.priceCents === null).reduce((n, g) => n + g.count, 0),
    buckets: {
      paying: inBucket("paying").length, failing: inBucket("failing").length, free: free.length,
      freeExempt: free.filter((r) => r.billingExempt).length, trialing: inBucket("trialing").length,
    },
    failing: [...inBucket("failing")].sort(byName),
    free: [...free].sort(byName),
  };
}

export const formatEuros = (cents: number) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
