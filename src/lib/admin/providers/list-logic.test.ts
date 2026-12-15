import { describe, expect, it } from "vitest";
import { filterProviders, isProviderActive, paginate, parseListParams, sortByCreatedDesc, summarize, toMillis, toProviderRow } from "./list-logic";

const row = (uid: string, d: Record<string, unknown>) => toProviderRow(uid, d);

describe("isProviderActive", () => {
  it("is inactive only when enable and isActive are both false (dashboard definition)", () => {
    expect(isProviderActive({})).toBe(true);
    expect(isProviderActive({ enable: false })).toBe(true);
    expect(isProviderActive({ isActive: false })).toBe(true);
    expect(isProviderActive({ enable: false, isActive: false })).toBe(false);
    expect(isProviderActive({ enable: true, isActive: false })).toBe(true);
  });
});

describe("toMillis", () => {
  it("handles timestamps, seconds, ms, ISO and junk", () => {
    expect(toMillis({ toMillis: () => 5 })).toBe(5);
    expect(toMillis({ _seconds: 2 })).toBe(2000);
    expect(toMillis(1_700_000_000)).toBe(1_700_000_000_000);
    expect(toMillis(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(toMillis("2026-01-01T00:00:00Z")).toBe(Date.parse("2026-01-01T00:00:00Z"));
    expect(toMillis("nope")).toBeNull();
    expect(toMillis(undefined)).toBeNull();
  });
});

describe("toProviderRow", () => {
  it("maps profile fields", () => {
    const r = row("u1", { companyName: " Chez Léa ", name: "Léa", email: "a@b.fr", countryCode: "+33", phone: "612345678", enable: false, isActive: false, subscriptionPlanCode: "pro", stripeSubscriptionStatus: "active", created_at: 1_700_000_000_000 });
    expect(r).toMatchObject({ uid: "u1", companyName: "Chez Léa", phone: "+33 612345678", active: false, planLabel: "pro", stripeStatus: "active", createdAtMs: 1_700_000_000_000 });
  });
  it("maps card fields (avatar, billing flags, split phone)", () => {
    const r = row("u", { profileImg: " https://x/y.jpg ", billingExempt: true, pendingPlanChange: { planCode: "pro" }, countryCode: "+33", phone: "6" });
    expect(r).toMatchObject({ profileImg: "https://x/y.jpg", billingExempt: true, hasPendingPlanChange: true, countryCode: "+33", localPhone: "6" });
    expect(row("u", {})).toMatchObject({ profileImg: "", billingExempt: false, hasPendingPlanChange: false });
  });
  it("prefers the plan name over the code", () => {
    expect(row("u", { subscriptionPlanName: "Salon", subscriptionPlanCode: "x" }).planLabel).toBe("Salon");
  });
});

describe("filter / search / paginate", () => {
  const rows = [
    row("1", { companyName: "Élégance Coiffure", email: "a@x.fr", enable: false, isActive: false, createdAt: 1_700_000_000_000 }),
    row("2", { companyName: "Beauté Zen", email: "zen@x.fr", createdAt: 1_800_000_000_000 }),
    row("3", { companyName: "Nails Bar", name: "Sam", companyUserName: "nails-bar", createdAt: 1_750_000_000_000 }),
  ];
  it("filters by status", () => {
    expect(filterProviders(rows, { status: "active", q: "" }).map((r) => r.uid)).toEqual(["2", "3"]);
    expect(filterProviders(rows, { status: "inactive", q: "" }).map((r) => r.uid)).toEqual(["1"]);
    expect(filterProviders(rows, { status: "all", q: "" })).toHaveLength(3);
  });
  it("searches accent- and case-insensitively across name, email, slug", () => {
    expect(filterProviders(rows, { status: "all", q: "elegance" }).map((r) => r.uid)).toEqual(["1"]);
    expect(filterProviders(rows, { status: "all", q: "ZEN@" }).map((r) => r.uid)).toEqual(["2"]);
    expect(filterProviders(rows, { status: "all", q: "nails-bar" }).map((r) => r.uid)).toEqual(["3"]);
    expect(filterProviders(rows, { status: "inactive", q: "zen" })).toEqual([]);
  });
  it("sorts newest first and summarizes", () => {
    expect(sortByCreatedDesc(rows).map((r) => r.uid)).toEqual(["2", "3", "1"]);
    expect(summarize(rows)).toEqual({ total: 3, active: 2, inactive: 1 });
  });
  it("paginates and clamps the page", () => {
    const items = Array.from({ length: 60 }, (_, i) => i);
    expect(paginate(items, 1, 25).items).toHaveLength(25);
    expect(paginate(items, 3, 25)).toMatchObject({ page: 3, pageCount: 3, total: 60 });
    expect(paginate(items, 3, 25).items).toHaveLength(10);
    expect(paginate(items, 99, 25).page).toBe(3);
    expect(paginate(items, -4, 25).page).toBe(1);
    expect(paginate([], 1).pageCount).toBe(1);
  });
  it("parses list params defensively", () => {
    expect(parseListParams({})).toEqual({ status: "all", q: "", page: 1 });
    expect(parseListParams({ statut: "inactive", q: "x", page: "2" })).toEqual({ status: "inactive", q: "x", page: 2 });
    expect(parseListParams({ statut: "weird", page: "abc" })).toMatchObject({ status: "all", page: 1 });
  });
});
