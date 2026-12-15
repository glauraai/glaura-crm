import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ requireAdmin: vi.fn(), logAdminAction: vi.fn() }));
vi.mock("@/lib/access", () => ({ requireAdmin: () => m.requireAdmin() }));
vi.mock("./audit", () => ({ logAdminAction: (e: unknown) => m.logAdminAction(e) }));
vi.mock("next/cache", async () => (await import("@/test/next-cache-mock")).nextCacheMock.module);

import { nextCacheMock } from "@/test/next-cache-mock";
import { refreshAdminCache } from "./cache-actions";

const fd = (scope: string) => { const f = new FormData(); f.set("scope", scope); return f; };

beforeEach(() => {
  nextCacheMock.reset(); m.requireAdmin.mockReset(); m.logAdminAction.mockReset();
  m.requireAdmin.mockResolvedValue({ id: "a1", email: "admin@glaura.ai" });
});

describe("refreshAdminCache", () => {
  it("requires admin and does nothing otherwise", async () => {
    m.requireAdmin.mockRejectedValue(new Error("forbidden"));
    await expect(refreshAdminCache(fd("dashboard"))).rejects.toThrow("forbidden");
    expect(nextCacheMock.updateTag).not.toHaveBeenCalled();
    expect(m.logAdminAction).not.toHaveBeenCalled();
  });
  it.each([
    ["dashboard", ["admin:counts", "admin:reports"]],
    ["rapports-reservations", ["admin:bookings:today", "admin:reports"]],
    ["rapports-activation", ["admin:reports"]],
    ["prestataires", ["admin:providers"]],
    ["utilisateurs", ["admin:users"]],
    ["services", ["admin:services"]],
    ["contenu", ["admin:videos", "admin:queries"]],
    ["facturation", ["admin:commission", "admin:subscriptions"]],
  ])("%s clears its tags and is audited as admin.cache_refresh", async (scope, tags) => {
    await refreshAdminCache(fd(scope));
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(tags);
    expect(m.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: "admin.cache_refresh", actorId: "a1", targetId: scope, ok: true }));
  });
  it("rejects an unknown scope without invalidating anything, and audits the failure", async () => {
    await refreshAdminCache(fd("everything"));
    expect(nextCacheMock.updateTag).not.toHaveBeenCalled();
    expect(m.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
  });
});
