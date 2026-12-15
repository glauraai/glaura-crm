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
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
  };
}

/** Plan code without cadence/commitment suffixes (`salon_v3_annual_3x` -> `salon_v3`). */
export function baseCode(code: string): string {
  return code.toLowerCase().replace(/_(annual_\d+x|commitment|yearly|monthly)$/, "");
}

/** An "active" subscription: Stripe status active or trialing, and not billing-exempt (nothing is invoiced). */
export const isActiveSubscription = (r: SubscriptionRow) => (ACTIVE_STATUSES as readonly string[]).includes(r.status) && !r.billingExempt;

export type PlanGroup = { planCode: string; planName: string; count: number; trialing: number; priceCents: number | null; mrrCents: number; providers: SubscriptionRow[] };
export type SubscriptionSummary = { groups: PlanGroup[]; activeCount: number; mrrCents: number; unpricedCount: number; pastDue: number };

/**
 * MRR is an ESTIMATE: catalogue list price x paying (status "active", not trialing) subscriptions.
 * Plans without a known catalogue price count towards `unpricedCount` and add 0. Discounts,
 * add-ons (Laura) and annual billing are not modelled.
 */
export function summarizeSubscriptions(rows: SubscriptionRow[]): SubscriptionSummary {
  const byPlan = new Map<string, SubscriptionRow[]>();
  for (const r of rows.filter(isActiveSubscription)) {
    const key = baseCode(r.planCode) || "inconnu";
    byPlan.set(key, [...(byPlan.get(key) ?? []), r]);
  }
  const groups: PlanGroup[] = [...byPlan.entries()].map(([planCode, providers]) => {
    const priceCents = PLAN_MONTHLY_HT_CENTS[planCode] ?? null;
    const paying = providers.filter((p) => p.status === "active").length;
    return {
      planCode, planName: providers.find((p) => p.planName)?.planName ?? planCode, count: providers.length,
      trialing: providers.length - paying, priceCents, mrrCents: priceCents === null ? 0 : priceCents * paying,
      providers: [...providers].sort((a, b) => a.companyName.localeCompare(b.companyName, "fr")),
    };
  }).sort((a, b) => b.count - a.count || a.planCode.localeCompare(b.planCode));
  return {
    groups,
    activeCount: groups.reduce((n, g) => n + g.count, 0),
    mrrCents: groups.reduce((n, g) => n + g.mrrCents, 0),
    unpricedCount: groups.filter((g) => g.priceCents === null).reduce((n, g) => n + g.count, 0),
    pastDue: rows.filter((r) => r.status === "past_due").length,
  };
}

export const formatEuros = (cents: number) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
