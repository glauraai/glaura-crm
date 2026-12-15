import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { requireAdmin, logAdminAction, revalidatePath, store } = vi.hoisted(() => ({
  requireAdmin: vi.fn(), logAdminAction: vi.fn(), revalidatePath: vi.fn(),
  store: { exists: true, data: {} as Record<string, unknown>, update: vi.fn(), get: vi.fn() },
}));
vi.mock("@/lib/access", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("../audit", () => ({ logAdminAction: (e: unknown) => logAdminAction(e) }));
vi.mock("next/cache", async () => ({ revalidatePath: (p: string) => revalidatePath(p), updateTag: (await import("@/test/next-cache-mock")).nextCacheMock.module.updateTag }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "SERVER_TS" } }));
vi.mock("@/lib/firebase-admin", () => ({
  getDb: () => ({ collection: (c: string) => ({ doc: (id: string) => ({ path: `${c}/${id}`, get: store.get, update: store.update }) }) }),
}));

import { nextCacheMock } from "@/test/next-cache-mock";
import * as actions from "./actions";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const audit = () => logAdminAction.mock.calls.at(-1)![0] as Record<string, unknown>;
const ids = { collection: "videos", videoId: "v1" };

beforeEach(() => {
  nextCacheMock.reset();
  for (const m of [requireAdmin, logAdminAction, revalidatePath, store.update, store.get]) m.mockReset();
  requireAdmin.mockResolvedValue({ id: "a1", email: "admin@glaura.ai" });
  store.get.mockImplementation(async () => ({ exists: store.exists, data: () => store.data }));
  store.exists = true;
  store.data = { status: "approved", isBoosted: false, isLive: true };
});

describe("admin gate", () => {
  it.each([["setVideoBoost", actions.setVideoBoost], ["setVideoSuspended", actions.setVideoSuspended], ["deleteVideoAction", actions.deleteVideoAction]])("%s requires admin", async (_n, fn) => {
    requireAdmin.mockRejectedValue(new Error("Accès réservé"));
    await expect(fn(null, fd(ids))).rejects.toThrow("Accès réservé");
    expect(store.update).not.toHaveBeenCalled();
    expect(logAdminAction).not.toHaveBeenCalled();
  });
});

describe("setVideoBoost", () => {
  it("sets isBoosted and audits before/after", async () => {
    const r = await actions.setVideoBoost(null, fd({ ...ids, boost: "true" }));
    expect(r).toMatchObject({ ok: true });
    expect(store.update).toHaveBeenCalledWith({ isBoosted: true });
    expect(audit()).toMatchObject({ action: "video.set_boost", targetId: "videos/v1", actorId: "a1", ok: true, payload: { before: { isBoosted: false }, after: { isBoosted: true } } });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/contenu");
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:videos"]);
  });
  it("audits a validation failure", async () => {
    const r = await actions.setVideoBoost(null, fd({ collection: "users", videoId: "v1", boost: "true" }));
    expect(r).toMatchObject({ ok: false });
    expect(store.update).not.toHaveBeenCalled();
    expect(audit()).toMatchObject({ ok: false, targetId: "users/v1" });
  });
  it("fails on a missing video", async () => {
    store.exists = false;
    expect(await actions.setVideoBoost(null, fd({ ...ids, boost: "true" }))).toMatchObject({ ok: false, message: "Vidéo introuvable." });
    expect(audit()).toMatchObject({ ok: false });
  });
});

describe("setVideoSuspended", () => {
  it("suspends then reactivates (approved)", async () => {
    await actions.setVideoSuspended(null, fd({ ...ids, suspend: "true" }));
    expect(store.update).toHaveBeenLastCalledWith({ status: "suspended" });
    store.data = { status: "suspended" };
    await actions.setVideoSuspended(null, fd({ ...ids, suspend: "false" }));
    expect(store.update).toHaveBeenLastCalledWith({ status: "approved" });
    expect(audit().payload).toEqual({ before: { status: "suspended" }, after: { status: "approved" } });
  });
  it("refuses to unsuspend a non-suspended or deleted video", async () => {
    expect(await actions.setVideoSuspended(null, fd({ ...ids, suspend: "false" }))).toMatchObject({ ok: false });
    store.data = { status: "deleted", isDeleted: true };
    expect(await actions.setVideoSuspended(null, fd({ ...ids, suspend: "true" }))).toMatchObject({ ok: false });
    expect(store.update).not.toHaveBeenCalled();
  });
});

describe("deleteVideoAction", () => {
  it("requires the confirm checkbox", async () => {
    expect(await actions.deleteVideoAction(null, fd(ids))).toMatchObject({ ok: false });
    expect(store.update).not.toHaveBeenCalled();
  });
  it("soft-deletes a provider video (isLive off, never a doc delete)", async () => {
    expect(await actions.deleteVideoAction(null, fd({ ...ids, confirm: "on" }))).toMatchObject({ ok: true });
    expect(store.update).toHaveBeenCalledWith({ isDeleted: true, status: "deleted", isLive: false, deletedAt: "SERVER_TS", deletedBy: "admin@glaura.ai" });
    expect(audit()).toMatchObject({ action: "video.delete", ok: true, payload: { mode: "soft" } });
  });
  it("does not touch isLive on customer videos and rejects double delete", async () => {
    await actions.deleteVideoAction(null, fd({ collection: "customer_videos", videoId: "c1", confirm: "on" }));
    expect(store.update.mock.calls[0][0]).not.toHaveProperty("isLive");
    store.data = { isDeleted: true };
    expect(await actions.deleteVideoAction(null, fd({ ...ids, confirm: "on" }))).toMatchObject({ ok: false });
  });
  it("audits a Firestore error without leaking it", async () => {
    store.update.mockRejectedValue(new Error("boom secret"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await actions.deleteVideoAction(null, fd({ ...ids, confirm: "on" }));
    expect(r).toMatchObject({ ok: false });
    expect((r as { message: string }).message).not.toContain("boom");
    expect(audit()).toMatchObject({ ok: false });
  });
});
