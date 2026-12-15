import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { requireAdmin, logAdminAction, revalidatePath, store } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  logAdminAction: vi.fn(),
  revalidatePath: vi.fn(),
  store: {
    categoryNameTaken: vi.fn(), uploadCategoryImage: vi.fn(), createCategory: vi.fn(), getCategory: vi.fn(), updateCategory: vi.fn(),
    listCategories: vi.fn(), writeSortOrders: vi.fn(), subcategoryNameTaken: vi.fn(), createSubcategory: vi.fn(), getSubcategory: vi.fn(),
    updateSubcategory: vi.fn(), planDeletion: vi.fn(), runCleanup: vi.fn(),
  },
}));
vi.mock("@/lib/access", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("../audit", () => ({ logAdminAction: (e: unknown) => logAdminAction(e) }));
vi.mock("next/cache", async () => ({ revalidatePath: (p: string) => revalidatePath(p), updateTag: (await import("@/test/next-cache-mock")).nextCacheMock.module.updateTag }));
vi.mock("./store", () => store);

import { nextCacheMock } from "@/test/next-cache-mock";
import * as actions from "./actions";

const fd = (o: Record<string, string | File>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const last = () => logAdminAction.mock.calls.at(-1)![0] as Record<string, unknown>;
const jpegFile = (size = 100) => new File([new Uint8Array([0xff, 0xd8, 0xff, ...new Uint8Array(size)])], "a.jpg", { type: "image/jpeg" });

beforeEach(() => {
  nextCacheMock.reset();
  for (const m of [requireAdmin, logAdminAction, revalidatePath, ...Object.values(store)]) m.mockReset();
  requireAdmin.mockResolvedValue({ id: "admin1", email: "admin@glaura.ai" });
});

describe("guards", () => {
  it("every action requires an admin and does nothing otherwise", async () => {
    requireAdmin.mockRejectedValue(new Error("Accès réservé"));
    await expect(actions.createCategoryAction(null, fd({ name: "x" }))).rejects.toThrow("Accès réservé");
    await expect(actions.deleteSubcategoryAction(null, fd({ subcategoryId: "s", confirmName: "x" }))).rejects.toThrow();
    expect(logAdminAction).not.toHaveBeenCalled();
    expect(store.runCleanup).not.toHaveBeenCalled();
  });
  it("audits validation failures", async () => {
    const r = await actions.createCategoryAction(null, fd({ name: " " }));
    expect(r).toMatchObject({ ok: false });
    expect(last()).toMatchObject({ ok: false, actorId: "admin1", action: "service_category.create" });
  });
});

describe("categories", () => {
  it("creates with a validated image upload and audits success", async () => {
    store.categoryNameTaken.mockResolvedValue(false);
    store.uploadCategoryImage.mockResolvedValue("https://url");
    const r = await actions.createCategoryAction(null, fd({ name: "Coiffure", image: jpegFile() }));
    expect(r).toMatchObject({ ok: true });
    expect(store.createCategory).toHaveBeenCalledWith({ name: "Coiffure", imageUrl: "https://url" });
    expect(last()).toMatchObject({ ok: true, payload: { name: "Coiffure", withImage: true } });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/services");
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:services"]);
  });
  it("rejects non-image uploads and duplicate names, auditing the failure", async () => {
    const bad = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    expect(await actions.createCategoryAction(null, fd({ name: "A", image: bad }))).toMatchObject({ ok: false });
    expect(store.uploadCategoryImage).not.toHaveBeenCalled();
    store.categoryNameTaken.mockResolvedValue(true);
    expect(await actions.createCategoryAction(null, fd({ name: "A" }))).toMatchObject({ ok: false, message: expect.stringContaining("déjà") });
    expect(last()).toMatchObject({ ok: false });
  });
  it("update requires a change", async () => {
    store.getCategory.mockResolvedValue({ id: "c1", name: "A" });
    expect(await actions.updateCategoryAction(null, fd({ categoryId: "c1", name: "A" }))).toMatchObject({ ok: false });
    store.categoryNameTaken.mockResolvedValue(false);
    expect(await actions.updateCategoryAction(null, fd({ categoryId: "c1", name: "B" }))).toMatchObject({ ok: true });
    expect(store.updateCategory).toHaveBeenCalledWith("c1", { name: "B" });
  });
  it("toggles active and reorders via batched sortOrders", async () => {
    store.getCategory.mockResolvedValue({ id: "c1", name: "A" });
    await actions.setCategoryActiveAction(null, fd({ categoryId: "c1", active: "false" }));
    expect(store.updateCategory).toHaveBeenCalledWith("c1", { isActive: false });
    store.listCategories.mockResolvedValue([{ id: "a", sortOrder: 0, createdAtMs: 0 }, { id: "b", sortOrder: 1, createdAtMs: 0 }]);
    expect(await actions.moveCategoryAction(null, fd({ categoryId: "b", direction: "up" }))).toMatchObject({ ok: true });
    expect(store.writeSortOrders).toHaveBeenCalledWith([{ id: "b", sortOrder: 0 }, { id: "a", sortOrder: 1 }]);
    expect(await actions.moveCategoryAction(null, fd({ categoryId: "a", direction: "up" }))).toMatchObject({ ok: false });
  });
  it("audits unexpected errors without leaking them", async () => {
    store.getCategory.mockRejectedValue(new Error("secret internals"));
    const r = await actions.setCategoryActiveAction(null, fd({ categoryId: "c1", active: "true" }));
    expect(r).toMatchObject({ ok: false });
    expect((r as { message: string }).message).not.toContain("secret");
    expect(last()).toMatchObject({ ok: false });
  });
});

describe("subcategories", () => {
  it("adds with the category name and blocks duplicates", async () => {
    store.getCategory.mockResolvedValue({ id: "c1", name: "Coiffure" });
    store.subcategoryNameTaken.mockResolvedValue(true);
    expect(await actions.addSubcategoryAction(null, fd({ categoryId: "c1", name: "Coupe" }))).toMatchObject({ ok: false });
    store.subcategoryNameTaken.mockResolvedValue(false);
    expect(await actions.addSubcategoryAction(null, fd({ categoryId: "c1", name: "Coupe" }))).toMatchObject({ ok: true });
    expect(store.createSubcategory).toHaveBeenCalledWith({ categoryId: "c1", categoryName: "Coiffure", name: "Coupe" });
  });
  it("approves and rejects only pending requests", async () => {
    store.getSubcategory.mockResolvedValue({ id: "s", name: "N", categoryId: "c", status: "approved" });
    expect(await actions.approveSubcategoryAction(null, fd({ subcategoryId: "s" }))).toMatchObject({ ok: false });
    store.getSubcategory.mockResolvedValue({ id: "s", name: "N", categoryId: "c", status: "requested" });
    expect(await actions.approveSubcategoryAction(null, fd({ subcategoryId: "s" }))).toMatchObject({ ok: true });
    expect(store.updateSubcategory).toHaveBeenCalledWith("s", { status: "approved", is_active: true });
    expect(await actions.rejectSubcategoryAction(null, fd({ subcategoryId: "s", reason: "Doublon" }))).toMatchObject({ ok: true });
    expect(store.updateSubcategory).toHaveBeenLastCalledWith("s", { status: "rejected", rejection_reason: "Doublon" });
  });
  it("deletes only after a matching typed name, recomputing the plan", async () => {
    store.getSubcategory.mockResolvedValue({ id: "s", name: "Coupe", categoryId: "c", status: "approved" });
    expect(await actions.deleteSubcategoryAction(null, fd({ subcategoryId: "s", confirmName: "coupe" }))).toMatchObject({ ok: false });
    expect(store.runCleanup).not.toHaveBeenCalled();
    const plan = { subcategoryId: "s", ops: [], counts: { services: 3, agents: 2, subcategory: "deactivate" } };
    store.planDeletion.mockResolvedValue(plan);
    const r = await actions.deleteSubcategoryAction(null, fd({ subcategoryId: "s", confirmName: "Coupe" }));
    expect(r).toMatchObject({ ok: true });
    expect(store.runCleanup).toHaveBeenCalledWith(plan);
    expect(last()).toMatchObject({ ok: true, payload: { servicesSoftDeleted: 3, agentsCleaned: 2, outcome: "deactivate" } });
  });
});
