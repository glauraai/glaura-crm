import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { requireAdmin, logAdminAction, revalidatePath, set, loadCommissionConfig } = vi.hoisted(() => ({
  requireAdmin: vi.fn(), logAdminAction: vi.fn(), revalidatePath: vi.fn(), set: vi.fn(), loadCommissionConfig: vi.fn(),
}));
vi.mock("@/lib/access", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("../audit", () => ({ logAdminAction: (e: unknown) => logAdminAction(e) }));
vi.mock("next/cache", async () => ({ revalidatePath: (p: string) => revalidatePath(p), updateTag: (await import("@/test/next-cache-mock")).nextCacheMock.module.updateTag }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "SERVER_TS" } }));
vi.mock("./data", () => ({ loadCommissionConfig: () => loadCommissionConfig() }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: () => ({ collection: (c: string) => ({ doc: (id: string) => ({ set: (d: unknown, o: unknown) => set(`${c}/${id}`, d, o) }) }) }) }));

import { nextCacheMock } from "@/test/next-cache-mock";
import { saveCommissionRates } from "./actions";

const valid = { freeDefault: "15", freeSalonAttributed: "5", noActiveSubscription: "15", paidApp: "12", paidAppManual: "2", paidDefault: "10", confirm: "on" };
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const audit = () => logAdminAction.mock.calls.at(-1)![0] as Record<string, unknown> & { payload: { before: Record<string, number>; after: Record<string, number>; changed: unknown } };

beforeEach(() => {
  nextCacheMock.reset();
  for (const m of [requireAdmin, logAdminAction, revalidatePath, set, loadCommissionConfig]) m.mockReset();
  requireAdmin.mockResolvedValue({ id: "a1", email: "admin@glaura.ai" });
  loadCommissionConfig.mockResolvedValue({ docId: "settings", exists: true, data: { free_plan_rate: 15, paid_plan_app_rate: 10 } });
});

describe("saveCommissionRates", () => {
  it("requires admin", async () => {
    requireAdmin.mockRejectedValue(new Error("Accès réservé"));
    await expect(saveCommissionRates(null, fd(valid))).rejects.toThrow("Accès réservé");
    expect(set).not.toHaveBeenCalled();
  });
  it("rejects without confirmation or with a bad rate, and audits the failure", async () => {
    expect(await saveCommissionRates(null, fd({ ...valid, confirm: "" }))).toMatchObject({ ok: false });
    expect(await saveCommissionRates(null, fd({ ...valid, paidApp: "0.5" }))).toMatchObject({ ok: false });
    expect(set).not.toHaveBeenCalled();
    expect(audit()).toMatchObject({ ok: false, action: "billing.commission_rates" });
  });
  it("merges the doc in one write and audits before/after", async () => {
    expect(await saveCommissionRates(null, fd(valid))).toMatchObject({ ok: true });
    expect(set).toHaveBeenCalledTimes(1);
    const [path, data, opts] = set.mock.calls[0];
    expect(path).toBe("commission/settings");
    expect(opts).toEqual({ merge: true });
    expect(data).toMatchObject({ paid_plan_app_rate: 12, commissionRateSchemaVersion: 2, updatedAt: "SERVER_TS", plan_origin_rates: { paid: { app_rate: 12 } } });
    expect(audit()).toMatchObject({ ok: true, targetId: "settings", actorEmail: "admin@glaura.ai" });
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:commission"]);
    expect(audit().payload.before.paidApp).toBe(10);
    expect(audit().payload.after.paidApp).toBe(12);
    expect(audit().payload.changed).toEqual([{ key: "paidApp", before: 10, after: 12 }]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/facturation");
  });
  it("audits a write failure", async () => {
    set.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await saveCommissionRates(null, fd(valid))).toMatchObject({ ok: false });
    expect(audit()).toMatchObject({ ok: false });
  });
});
