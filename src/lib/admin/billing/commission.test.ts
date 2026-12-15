import { describe, expect, it } from "vitest";
import { BACKEND_DEFAULT_RATES, buildCommissionDoc, commissionFormSchema, diffRates, parseRate, readCommissionRates, readRatePercent } from "./commission";

const form = { freeDefault: "15", freeSalonAttributed: "5", noActiveSubscription: "15", paidApp: "10", paidAppManual: "2", paidDefault: "10", confirm: "on" };

describe("parseRate", () => {
  it("accepts 0, percentages and decimal commas", () => {
    expect(parseRate("0")).toEqual({ ok: true, value: 0 });
    expect(parseRate("12,5")).toEqual({ ok: true, value: 12.5 });
    expect(parseRate(" 100 ")).toEqual({ ok: true, value: 100 });
  });
  it.each(["", "abc", "-1", "101", "12.345", "1e2", "0.5", "1"])("rejects %j", (v) => {
    expect(parseRate(v).ok).toBe(false);
  });
});

describe("commissionFormSchema", () => {
  it("parses a valid form into numbers", () => {
    expect(commissionFormSchema.parse(form)).toMatchObject({ freeDefault: 15, paidAppManual: 2 });
  });
  it("requires confirmation and names the failing field", () => {
    expect(commissionFormSchema.safeParse({ ...form, confirm: undefined }).success).toBe(false);
    const r = commissionFormSchema.safeParse({ ...form, paidApp: "150" });
    expect(!r.success && r.error.issues[0].message).toContain("Payant, app");
  });
});

describe("buildCommissionDoc", () => {
  it("writes the Flutter shape plus the backend-read provider_attributed keys", () => {
    const doc = buildCommissionDoc({ freeDefault: 15, freeSalonAttributed: 5, noActiveSubscription: 15, paidApp: 10, paidAppManual: 2, paidDefault: 10 });
    expect(doc).toEqual({
      plan_origin_rates: {
        free: { default_rate: 15, panel_manual_rate: 5, provider_attributed_rate: 5 },
        paid: { app_rate: 10, app_manual_rate: 2, default_rate: 10 },
        no_active_subscription: { default_rate: 15 },
      },
      free_plan_rate: 15, free_panel_manual_rate: 5, free_provider_attributed_rate: 5,
      paid_plan_app_rate: 10, paid_plan_app_manual_rate: 2, paid_plan_default_rate: 10,
      no_active_subscription_rate: 15, commissionRateSchemaVersion: 2,
    });
  });
  it("round-trips through readCommissionRates", () => {
    const rates = { freeDefault: 12.5, freeSalonAttributed: 3, noActiveSubscription: 20, paidApp: 8, paidAppManual: 0, paidDefault: 9 };
    expect(readCommissionRates(buildCommissionDoc(rates))).toEqual(rates);
  });
});

describe("readCommissionRates", () => {
  it("falls back to backend defaults for an empty or missing doc", () => {
    expect(readCommissionRates(null)).toEqual(BACKEND_DEFAULT_RATES);
    expect(readCommissionRates({})).toEqual(BACKEND_DEFAULT_RATES);
  });
  it("normalises like the backend (fractions <= 1, percentages > 1) and honours legacy flat keys", () => {
    expect(readRatePercent(0.15, 1)).toBe(15);
    expect(readRatePercent("10", 1)).toBe(10);
    expect(readRatePercent(1, 5)).toBe(100);
    expect(readRatePercent("x", 7)).toBe(7);
    expect(readRatePercent(-3, 7)).toBe(7);
    expect(readCommissionRates({ free_plan_rate: 0.2, paid_plan_app_rate: 11 })).toMatchObject({ freeDefault: 20, paidApp: 11 });
  });
  it("ignores panel_manual_rate (not read by the backend)", () => {
    expect(readCommissionRates({ plan_origin_rates: { free: { panel_manual_rate: 0 } } }).freeSalonAttributed).toBe(5);
  });
});

describe("diffRates", () => {
  it("lists only changed rates", () => {
    expect(diffRates(BACKEND_DEFAULT_RATES, { ...BACKEND_DEFAULT_RATES, paidApp: 12 })).toEqual([{ key: "paidApp", before: 10, after: 12 }]);
    expect(diffRates(BACKEND_DEFAULT_RATES, BACKEND_DEFAULT_RATES)).toEqual([]);
  });
});
