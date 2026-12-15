import { describe, expect, it } from "vitest";
import { baseCode, formatEuros, summarizeSubscriptions, toSubscriptionRow, type SubscriptionRow } from "./subscriptions-logic";

const sub = (o: Partial<SubscriptionRow>): SubscriptionRow => ({ providerId: "p", companyName: "Salon", planCode: "salon_v3", planName: "", status: "active", billingExempt: false, isLive: true, createdAtMs: null, ...o });

describe("toSubscriptionRow", () => {
  it("prefers stripeSubscription* fields and lower-cases status", () => {
    expect(toSubscriptionRow("u", { companyName: " A ", stripeSubscriptionPlanCode: "pro", subscriptionPlanCode: "free", stripeSubscriptionStatus: "Active", billingExempt: true, stripeSubscriptionIsLive: false }))
      .toMatchObject({ providerId: "u", companyName: "A", planCode: "pro", status: "active", billingExempt: true, isLive: false });
    expect(toSubscriptionRow("u", { subscriptionPlanCode: "basic" }).planCode).toBe("basic");
  });
});

describe("baseCode", () => {
  it("strips cadence and commitment suffixes", () => {
    expect(baseCode("salon_v3_annual_3x")).toBe("salon_v3");
    expect(baseCode("solo_pro_v3_commitment")).toBe("solo_pro_v3");
    expect(baseCode("pro_yearly")).toBe("pro");
  });
});

describe("summarizeSubscriptions", () => {
  const rows = [
    sub({ providerId: "1", planCode: "salon_v3" }),
    sub({ providerId: "2", planCode: "salon_v3_annual_3x" }),
    sub({ providerId: "3", planCode: "salon_v3", status: "trialing" }),
    sub({ providerId: "4", planCode: "essentiel_v3" }),
    sub({ providerId: "5", planCode: "pro" }),
    sub({ providerId: "6", planCode: "salon_v3", billingExempt: true }),
    sub({ providerId: "7", planCode: "salon_v3", status: "canceled" }),
    sub({ providerId: "8", planCode: "salon_v3", status: "past_due" }),
  ];
  const s = summarizeSubscriptions(rows);
  it("counts only active/trialing, non-exempt subscriptions, grouped by base plan", () => {
    expect(s.activeCount).toBe(5);
    expect(s.groups.map((g) => [g.planCode, g.count, g.trialing])).toEqual([["salon_v3", 3, 1], ["essentiel_v3", 1, 0], ["pro", 1, 0]]);
  });
  it("estimates MRR on paying subscriptions with known prices only", () => {
    expect(s.mrrCents).toBe(2 * 7900 + 1490);
    expect(s.unpricedCount).toBe(1);
    expect(s.groups.find((g) => g.planCode === "pro")).toMatchObject({ priceCents: null, mrrCents: 0 });
  });
  it("counts past_due separately", () => {
    expect(s.pastDue).toBe(1);
  });
  it("handles empty input and formats euros", () => {
    expect(summarizeSubscriptions([])).toMatchObject({ activeCount: 0, mrrCents: 0, groups: [] });
    expect(formatEuros(1490).replace(/\s/g, " ")).toContain("14,90");
  });
});
