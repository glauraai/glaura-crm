import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const gatewayFetch = vi.fn();
vi.mock("@/lib/admin/gateway", () => ({ adminGatewayFetch: (...a: unknown[]) => gatewayFetch(...a) }));
const get = vi.fn();
const select = vi.fn(() => ({ limit: () => ({ get }) }));
const where2 = vi.fn(() => ({ select }));
const where1 = vi.fn(() => ({ where: where2 }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: () => ({ collection: () => ({ where: where1 }) }) }));

import { BOOKING_FIELDS, loadActivation, loadBookingsReport, loadProviderMetrics, loadSalonsPerDay } from "./loaders";

const ts = (ms: number) => ({ toMillis: () => ms });

beforeEach(() => { gatewayFetch.mockReset(); get.mockReset(); });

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
