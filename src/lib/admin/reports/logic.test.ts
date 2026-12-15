import { describe, expect, it } from "vitest";
import { absoluteChange, conversion, percentChange, resolveProviderQuery, visibleProviders } from "./provider-metrics-logic";
import { rollingAverage, salonsKpis, signed, sortedSalons } from "./salons-logic";
import { parseReportParams } from "./search-params";
import { providerMetricsSchema, salonsPerDaySchema, activationSchema } from "./remote-schemas";
import type { ProviderMetricsRow, SalonsPerDayReport } from "./remote-schemas";

const now = new Date("2026-12-15T10:00:00Z"); // Paris 2026-12-15 -> yesterday 2026-12-14

describe("resolveProviderQuery", () => {
  const q = (p: Parameters<typeof resolveProviderQuery>[0], f?: string, t?: string) => resolveProviderQuery(p, f, t, now);
  it("builds presets ending yesterday", () => {
    expect(q("yesterday")).toEqual({ ok: true, query: { allTime: false, from: "2026-12-14", to: "2026-12-14" } });
    expect(q("last7")).toEqual({ ok: true, query: { allTime: false, from: "2026-12-08", to: "2026-12-14" } });
    expect(q("last30")).toMatchObject({ query: { from: "2026-11-15" } });
    expect(q("month")).toMatchObject({ query: { from: "2026-12-01", to: "2026-12-14" } });
    expect(q("lastMonth")).toMatchObject({ query: { from: "2026-11-01", to: "2026-11-30" } });
    expect(q("year")).toMatchObject({ query: { from: "2026-01-01" } });
    expect(q("all")).toEqual({ ok: true, query: { allTime: true } });
  });
  it("validates custom ranges (<= 366 days, up to yesterday, since 2020)", () => {
    expect(q("custom", "2025-12-14", "2026-12-14").ok).toBe(true); // 366 days
    expect(q("custom", "2025-12-13", "2026-12-14").ok).toBe(false); // 367
    expect(q("custom", "2026-12-01", "2026-12-15").ok).toBe(false); // today
    expect(q("custom", "2019-12-31", "2020-01-05").ok).toBe(false);
    expect(q("custom", "2026-12-10", "2026-12-01").ok).toBe(false);
    expect(q("custom").ok).toBe(false);
  });
});

const row = (o: Partial<ProviderMetricsRow>): ProviderMetricsRow => ({
  id: "i", name: "Salon", email: null, signupDate: null, isActive: true, created: 0, validated: 0, cancelled: 0, gmvEur: 0, depositsCount: 0, depositsEur: 0,
  servicesBooked: 0, activeServices: null, views: null, uniqueCustomers: 0, repeatCustomers: 0, lastBookingAt: null, origins: { app: 0, website: 0, laura: 0, manual: 0 }, ...o,
});

describe("visibleProviders", () => {
  const rows = [row({ id: "a", name: "Zed", gmvEur: 10, created: 1, email: "z@x.fr" }), row({ id: "b", name: "Alma", gmvEur: 50, created: 2 }), row({ id: "c", name: "Mia", gmvEur: 0, created: 0 })];
  it("defaults to GMV desc", () => expect(visibleProviders(rows, { dir: "desc", hideZero: false }).map((r) => r.id)).toEqual(["b", "a", "c"]));
  it("sorts by name asc", () => expect(visibleProviders(rows, { sort: "name", dir: "asc", hideZero: false }).map((r) => r.id)).toEqual(["b", "c", "a"]));
  it("hides salons with 0 bookings", () => expect(visibleProviders(rows, { dir: "desc", hideZero: true }).map((r) => r.id)).toEqual(["b", "a"]));
  it("searches name and email", () => {
    expect(visibleProviders(rows, { dir: "desc", hideZero: false, q: "z@x" }).map((r) => r.id)).toEqual(["a"]);
    expect(visibleProviders(rows, { dir: "desc", hideZero: false, q: "AL" }).map((r) => r.id)).toEqual(["b"]);
  });
  it("puts null values last in both directions and ignores unknown sort keys", () => {
    const r2 = [row({ id: "n", views: null }), row({ id: "v1", views: 5 }), row({ id: "v2", views: 9 })];
    expect(visibleProviders(r2, { sort: "views", dir: "desc", hideZero: false }).map((r) => r.id)).toEqual(["v2", "v1", "n"]);
    expect(visibleProviders(r2, { sort: "views", dir: "asc", hideZero: false }).map((r) => r.id)).toEqual(["v1", "v2", "n"]);
    expect(visibleProviders(rows, { sort: "__proto__", dir: "desc", hideZero: false })).toHaveLength(3);
  });
  it("derives conversion only above the view threshold", () => {
    expect(conversion(row({ views: 19, origins: { app: 5, website: 5, laura: 0, manual: 0 } }))).toBeNull();
    expect(conversion(row({ views: 100, origins: { app: 5, website: 5, laura: 3, manual: 1 } }))).toBe(0.1);
  });
  it("formats changes", () => {
    expect(percentChange(110, 100)).toBe("+10.0 %");
    expect(percentChange(5, 0)).toBeNull();
    expect(absoluteChange(3, 5)).toBe("-2");
    expect(absoluteChange(3, null)).toBeNull();
  });
});

describe("salons logic", () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ day: `d${i}`, bookings: 1, salons: i < 7 ? 1 : 3 }));
  it("rolling average uses available points first", () => {
    expect(rollingAverage([2, 4, 6])).toEqual([2, 3, 4]);
    expect(rollingAverage([1, 1, 1, 1, 1, 1, 1, 8], 7)[7]).toBe(2);
  });
  it("computes KPIs from days and months", () => {
    const report = { days: mk(14), months: [{ month: "2026-11", bookings: 1, salons: 4, days: 30, partial: false }, { month: "2026-12", bookings: 1, salons: 2, days: 5, partial: true }] } as unknown as SalonsPerDayReport;
    const k = salonsKpis(report);
    expect(k.last7Avg).toBe(3);
    expect(k.prev7Avg).toBe(1);
    expect(k.avgDelta).toBe(2);
    expect(k.thisMonth?.salons).toBe(2);
    expect(k.prevMonth?.salons).toBe(4);
    expect(salonsKpis({ days: mk(3), months: [] } as unknown as SalonsPerDayReport).prev7Avg).toBeNull();
  });
  it("signs deltas, rounding first", () => {
    expect(signed(0.04, 1)).toBe("±0");
    expect(signed(-1.26, 1)).toBe("−1.3");
    expect(signed(2, 0)).toBe("+2");
  });
  it("sorts and filters salons", () => {
    const salons = [
      { id: "1", name: "B", bookings: 5, activeDays: 2, firstDay: "2026-01-02", lastDay: "2026-02-01" },
      { id: "2", name: "a", bookings: 9, activeDays: 1, firstDay: "2026-01-01", lastDay: "2026-03-01" },
    ];
    expect(sortedSalons(salons, undefined, "desc").map((s) => s.id)).toEqual(["2", "1"]);
    expect(sortedSalons(salons, "name", "asc").map((s) => s.id)).toEqual(["2", "1"]);
    expect(sortedSalons(salons, "firstDay", "desc").map((s) => s.id)).toEqual(["1", "2"]);
    expect(sortedSalons(salons, "name", "asc", "B").map((s) => s.id)).toEqual(["1"]);
  });
});

describe("parseReportParams", () => {
  it("defaults and falls back on invalid values", () => {
    const p = parseReportParams({});
    expect(p).toMatchObject({ tab: "reservations", periode: "yesterday", pp: "last30", dir: "desc", masquer: false, gran: "day", preset: "7", plateforme: "all" });
    const bad = parseReportParams({ tab: "nope", periode: ["week", "x"], du: "2026-13-40", version: "bad version!", masquer: "1", dir: "up" });
    expect(bad).toMatchObject({ tab: "reservations", periode: "week", du: undefined, version: undefined, masquer: true, dir: "desc" });
  });
});

describe("remote schemas", () => {
  it("parses a salons-per-day payload and names unnamed salons", () => {
    const r = salonsPerDaySchema.parse({
      schemaVersion: 1, generatedAt: "2026-12-15T00:00:00Z", range: { from: "2026-02-01", to: "2026-12-14", timeZone: "Europe/Paris" }, totals: { bookings: 3, salons: 1 },
      days: [{ day: "2026-12-14", bookings: 3, salons: 1 }], weeks: [], months: [], salons: [{ id: "s", name: " ", bookings: 3, activeDays: 1, firstDay: "2026-12-14", lastDay: "2026-12-14" }],
    });
    expect(r.salons[0].name).toBe("Salon sans nom");
  });
  it("rejects malformed provider metrics", () => {
    expect(providerMetricsSchema.safeParse({ generatedAt: "x" }).success).toBe(false);
  });
  it("accepts activation payloads whose analytics are not configured", () => {
    const r = activationSchema.parse({
      generatedAt: "x", range: { from: "a", to: "b", timeZone: "Europe/Paris" },
      bookings: { status: "ready", created: 1, validated: 1, cancelled: 0, pending: 0, uniqueBookers: 1, firstAppBookers: null, entryPoints: [], daily: [] },
      analytics: { status: "not_configured" },
    });
    expect(r.analytics.stages).toEqual([]);
    expect(r.analytics.funnel).toBeNull();
  });
});
