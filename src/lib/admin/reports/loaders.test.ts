import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", async () => (await import("@/test/next-cache-mock")).nextCacheMock.module);
const gatewayFetch = vi.fn();
vi.mock("@/lib/admin/gateway", () => ({ adminGatewayFetch: (...a: unknown[]) => gatewayFetch(...a) }));
const get = vi.fn();
const select = vi.fn(() => ({ limit: () => ({ get }) }));
const where2 = vi.fn(() => ({ select }));
const where1 = vi.fn(() => ({ where: where2 }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: () => ({ collection: () => ({ where: where1 }) }) }));

import { nextCacheMock } from "@/test/next-cache-mock";
import { BOOKING_FIELDS, MAX_BOOKING_DOCS, loadActivation, loadBookingsReport, loadProviderMetrics, loadSalonsPerDay } from "./loaders";

const ts = (ms: number) => ({ toMillis: () => ms });

beforeEach(() => { gatewayFetch.mockReset(); get.mockReset(); nextCacheMock.reset(); });

describe("loadBookingsReport", () => {
  it("reads with a field mask on the Paris-day bounds and aggregates", async () => {
    get.mockResolvedValue({ size: 1, docs: [{ id: "b1", data: () => ({ service_provider_id: "p", status: 4, amount: 20, createdAt: ts(5), serviceProviderInfo: { name: "S" } }) }] });
    const r = await loadBookingsReport({ from: "2026-12-14", to: "2026-12-14" });
    expect(select).toHaveBeenCalledWith(...BOOKING_FIELDS);
    expect(where1).toHaveBeenCalledWith("createdAt", ">=", new Date("2026-12-13T23:00:00.000Z"));
    expect(where2).toHaveBeenCalledWith("createdAt", "<", new Date("2026-12-14T23:00:00.000Z"));
    expect(r).toMatchObject({ ok: true, data: { truncated: false, report: { totalBookings: 1, revenue: 20 } } });
  });
  it("never throws: Firestore errors become a French note", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockRejectedValue(new Error("boom"));
    expect(await loadBookingsReport({ from: "2026-12-14", to: "2026-12-14" })).toMatchObject({ ok: false, error: expect.stringContaining("réservations") });
  });
});

describe("gateway loaders", () => {
  it("maps gateway statuses to French notes", async () => {
    gatewayFetch.mockResolvedValue({ ok: false, status: 413, error: "x" });
    expect(await loadSalonsPerDay()).toMatchObject({ ok: false, error: expect.stringContaining("trop de réservations") });
    gatewayFetch.mockResolvedValue({ ok: false, error: "Erreur réseau vers la passerelle." });
    expect(await loadSalonsPerDay()).toMatchObject({ ok: false, error: expect.stringContaining("Erreur réseau") });
  });
  it("flags unexpected payloads instead of throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    gatewayFetch.mockResolvedValue({ ok: true, data: { nope: 1 } });
    expect(await loadProviderMetrics({ allTime: true })).toMatchObject({ ok: false, error: expect.stringContaining("illisible") });
  });
  it("passes the right query params", async () => {
    gatewayFetch.mockResolvedValue({ ok: false, error: "e" });
    await loadProviderMetrics({ allTime: true });
    expect(gatewayFetch).toHaveBeenLastCalledWith("adminProviderMetrics", expect.objectContaining({ query: { period: "all" } }));
    await loadProviderMetrics({ allTime: false, from: "2026-01-01", to: "2026-01-31" });
    expect(gatewayFetch).toHaveBeenLastCalledWith("adminProviderMetrics", expect.objectContaining({ query: { from: "2026-01-01", to: "2026-01-31" } }));
    await loadActivation({ from: "2026-12-08", to: "2026-12-14" }, "ios", "3.8.1");
    expect(gatewayFetch).toHaveBeenLastCalledWith("adminAppActivationDashboard", expect.objectContaining({ query: { from: "2026-12-08", to: "2026-12-14", platform: "ios", appVersion: "3.8.1" } }));
    await loadActivation({ from: "2026-12-08", to: "2026-12-14" }, "all");
    expect(gatewayFetch).toHaveBeenLastCalledWith("adminAppActivationDashboard", expect.objectContaining({ query: { from: "2026-12-08", to: "2026-12-14" } }));
  });
});

describe("bookings per-day cache", () => {
  const NOW = new Date("2026-12-15T10:00:00Z"); // Paris day 2026-12-15
  const doc = (id: string, createdAtMs: number) => ({ id, data: () => ({ service_provider_id: "p", status: 4, amount: 10, createdAt: ts(createdAtMs), serviceProviderInfo: { name: "S" } }) });
  const dayOf = (call: unknown[]) => (call[2] as Date).toISOString();

  it("splits a range into one Firestore read per Paris day and merges them", async () => {
    where1.mockClear();
    get.mockImplementation(async () => ({ size: 1, docs: [doc(`b${get.mock.calls.length}`, 1)] }));
    const r = await loadBookingsReport({ from: "2026-12-13", to: "2026-12-15" }, NOW);
    expect(where1.mock.calls.map(dayOf)).toEqual(["2026-12-12T23:00:00.000Z", "2026-12-13T23:00:00.000Z", "2026-12-14T23:00:00.000Z"]);
    expect(r).toMatchObject({ ok: true, data: { truncated: false, report: { totalBookings: 3, revenue: 30 } } });
  });

  it("reuses cached days: an overlapping range only reads the new day", async () => {
    get.mockImplementation(async () => ({ size: 1, docs: [doc("b", 1)] }));
    await loadBookingsReport({ from: "2026-12-13", to: "2026-12-14" }, NOW);
    get.mockClear();
    await loadBookingsReport({ from: "2026-12-12", to: "2026-12-14" }, NOW);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("past days get 30 days, today 1 hour + the today tag, and the class is part of the key", async () => {
    get.mockResolvedValue({ size: 0, docs: [] });
    await loadBookingsReport({ from: "2026-12-14", to: "2026-12-15" }, NOW);
    const [past, today] = nextCacheMock.calls;
    expect(past).toMatchObject({ revalidate: 30 * 86400, tags: ["admin:bookings"] });
    expect(today).toMatchObject({ revalidate: 3600, tags: ["admin:bookings", "admin:bookings:today"] });
    expect(past.keyParts).toContain("past");
    expect(today.keyParts).toContain("live");
    // the next day, 2026-12-15 is final: a different key, so the 1 h "live" entry is never served as final
    nextCacheMock.calls.length = 0;
    get.mockClear();
    await loadBookingsReport({ from: "2026-12-15", to: "2026-12-15" }, new Date("2026-12-15T23:30:00Z"));
    expect(nextCacheMock.calls[0]).toMatchObject({ revalidate: 30 * 86400, hit: false });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures and reports the first error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ size: 0, docs: [] });
    expect(await loadBookingsReport({ from: "2026-12-14", to: "2026-12-14" }, NOW)).toMatchObject({ ok: false, error: expect.stringContaining("réservations") });
    expect(nextCacheMock.store.size).toBe(0);
    expect(await loadBookingsReport({ from: "2026-12-14", to: "2026-12-14" }, NOW)).toMatchObject({ ok: true });
  });

  it("flags truncation when the days together exceed the cap", async () => {
    get.mockResolvedValue({ size: MAX_BOOKING_DOCS + 1, docs: Array.from({ length: MAX_BOOKING_DOCS + 1 }, (_, i) => doc(`b${i}`, 1)) });
    expect(await loadBookingsReport({ from: "2026-12-14", to: "2026-12-14" }, NOW)).toMatchObject({ ok: true, data: { truncated: true } });
  });
});

describe("gateway report cache policy", () => {
  const NOW = new Date("2026-12-15T10:00:00Z");
  const okRemote = () => gatewayFetch.mockResolvedValue({ ok: true, data: { generatedAt: "x", range: { from: "2026-12-01", to: "2026-12-14" }, totals: { salons: 0, bookings: 0 }, days: [], weeks: [], months: [], salons: [] } });

  it("range ending before today: 7 days; including today or no range: 1 hour; tagged admin:reports", async () => {
    gatewayFetch.mockResolvedValue({ ok: false, error: "e" });
    await loadActivation({ from: "2026-12-08", to: "2026-12-14" }, "all", undefined, NOW);
    await loadActivation({ from: "2026-12-09", to: "2026-12-15" }, "all", undefined, NOW);
    await loadSalonsPerDay(NOW);
    await loadProviderMetrics({ allTime: true }, NOW);
    await loadProviderMetrics({ allTime: false, from: "2026-12-01", to: "2026-12-14" }, NOW);
    expect(nextCacheMock.calls.map((c) => [c.revalidate, c.tags])).toEqual([
      [7 * 86400, ["admin:reports"]], [3600, ["admin:reports"]], [3600, ["admin:reports"]], [3600, ["admin:reports"]], [7 * 86400, ["admin:reports"]],
    ]);
  });

  it("is keyed by the full params, hits the gateway once per key and never stores failures", async () => {
    gatewayFetch.mockResolvedValue({ ok: false, error: "e" });
    await loadActivation({ from: "2026-12-08", to: "2026-12-14" }, "ios", "3.8.1", NOW);
    expect(nextCacheMock.store.size).toBe(0);
    await loadActivation({ from: "2026-12-08", to: "2026-12-14" }, "ios", "3.8.1", NOW);
    expect(gatewayFetch).toHaveBeenCalledTimes(2);
    okRemote();
    gatewayFetch.mockClear();
    await loadSalonsPerDay(NOW);
    const second = await loadSalonsPerDay(NOW);
    expect(gatewayFetch).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({ ok: true, fetchedAt: expect.any(Number) });
  });
});
