import { describe, expect, it } from "vitest";
import { baseCode, formatEuros, subscriptionBucket, summarizeSubscriptions, toSubscriptionRow, type SubscriptionRow } from "./subscriptions-logic";

const sub = (o: Partial<SubscriptionRow>): SubscriptionRow => ({ providerId: "p", companyName: "Salon", planCode: "salon_v3", planName: "", status: "active", billingExempt: false, isLive: true, accountRestricted: false, restrictedReason: "", createdAtMs: null, ...o });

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

describe("subscriptionBucket", () => {
  it("classifies each bucket", () => {
    expect(subscriptionBucket(sub({}))).toBe("paying");
    expect(subscriptionBucket(sub({ status: "trialing" }))).toBe("trialing");
    expect(subscriptionBucket(sub({ status: "past_due" }))).toBe("failing");
    expect(subscriptionBucket(sub({ status: "unpaid" }))).toBe("failing");
    expect(subscriptionBucket(sub({ accountRestricted: true }))).toBe("failing");
    expect(subscriptionBucket(sub({ planCode: "free" }))).toBe("free");
    expect(subscriptionBucket(sub({ planCode: "free_monthly" }))).toBe("free");
    expect(subscriptionBucket(sub({ billingExempt: true }))).toBe("free");
  });
  it("failing wins over free and trialing", () => {
    expect(subscriptionBucket(sub({ planCode: "free", status: "past_due" }))).toBe("failing");
    expect(subscriptionBucket(sub({ billingExempt: true, accountRestricted: true }))).toBe("failing");
    expect(subscriptionBucket(sub({ status: "trialing", accountRestricted: true }))).toBe("failing");
  });
  it("free wins over trialing", () => {
    expect(subscriptionBucket(sub({ planCode: "free", status: "trialing" }))).toBe("free");
  });
  it("excludes test-mode and dead statuses", () => {
    expect(subscriptionBucket(sub({ isLive: false, status: "past_due" }))).toBe("other");
    for (const status of ["canceled", "incomplete", "incomplete_expired", ""]) expect(subscriptionBucket(sub({ status }))).toBe("other");
    expect(subscriptionBucket(sub({ isLive: null }))).toBe("paying");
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
    sub({ providerId: "8", companyName: "Zed", planCode: "salon_v3", status: "past_due" }),
    sub({ providerId: "9", companyName: "Alpha", planCode: "free", status: "unpaid" }),
    sub({ providerId: "10", planCode: "free" }),
    sub({ providerId: "11", planCode: "salon_v3", isLive: false }),
    sub({ providerId: "12", planCode: "salon_v3", accountRestricted: true, restrictedReason: "3 échecs" }),
  ];
  const s = summarizeSubscriptions(rows);
  it("counts buckets", () => {
    expect(s.buckets).toEqual({ paying: 4, failing: 3, free: 2, freeExempt: 1, trialing: 1 });
  });
  it("lists failing subscriptions sorted by name", () => {
    expect(s.failing.map((r) => r.providerId)).toEqual(["9", "12", "8"]);
  });
  it("lists free subscriptions (free plan or exempt) sorted by name", () => {
    expect(s.free.map((r) => [r.providerId, r.billingExempt])).toEqual([["6", true], ["10", false]]);
  });
  it("groups only paying + trialing, grouped by base plan", () => {
    expect(s.activeCount).toBe(5);
    expect(s.groups.map((g) => [g.planCode, g.count, g.trialing])).toEqual([["salon_v3", 3, 1], ["essentiel_v3", 1, 0], ["pro", 1, 0]]);
    expect(s.groups.some((g) => g.planCode === "free")).toBe(false);
  });
  it("estimates MRR on paying subscriptions with known prices only", () => {
    expect(s.mrrCents).toBe(2 * 7900 + 1490);
    expect(s.unpricedCount).toBe(1);
    expect(s.groups.find((g) => g.planCode === "pro")).toMatchObject({ priceCents: null, mrrCents: 0 });
  });
  it("handles empty input and formats euros", () => {
    expect(summarizeSubscriptions([])).toMatchObject({ activeCount: 0, mrrCents: 0, groups: [], failing: [], buckets: { paying: 0, failing: 0, free: 0, freeExempt: 0, trialing: 0 } });
    expect(formatEuros(1490).replace(/\s/g, " ")).toContain("14,90");
  });
});

describe("subscriptionBucket — dead free subscriptions", () => {
  it("does not count a canceled free-plan or exempt subscription as free", () => {
    const dead = { providerId: "p", companyName: "A", planCode: "free", planName: "Free", status: "canceled", billingExempt: false, isLive: true, accountRestricted: false, restrictedReason: "", createdAtMs: null };
    expect(subscriptionBucket(dead)).toBe("other");
    expect(subscriptionBucket({ ...dead, planCode: "salon_v3", billingExempt: true })).toBe("other");
    expect(subscriptionBucket({ ...dead, status: "active" })).toBe("free");
  });
});

