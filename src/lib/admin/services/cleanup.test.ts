import { describe, expect, it, vi } from "vitest";
import { BATCH_LIMIT, chunkOps, cleanAgentMaps, executeCleanupPlan, planSubcategoryCleanup, type DbLike } from "./cleanup";

const agent = (id: string, categorySubcategories: unknown, subcategoryServices: unknown) => ({ id, categorySubcategories, subcategoryServices });

describe("cleanAgentMaps", () => {
  it("removes the id from lists and keys without mutating the input", () => {
    const a = agent("a1", { c1: ["s1", "s2"], c2: ["s3"] }, { s1: ["x"], s2: ["y"] });
    const snapshot = JSON.stringify(a);
    const r = cleanAgentMaps(a, "s1");
    expect(r).toEqual({ changed: true, categorySubcategories: { c1: ["s2"], c2: ["s3"] }, subcategoryServices: { s2: ["y"] } });
    expect(JSON.stringify(a)).toBe(snapshot);
  });
  it("detects key-only and list-only references", () => {
    expect(cleanAgentMaps(agent("a", {}, { s1: [] }), "s1").changed).toBe(true);
    expect(cleanAgentMaps(agent("a", { c: ["s1"] }, {}), "s1").changed).toBe(true);
  });
  it("is unchanged for unrelated, missing or malformed maps", () => {
    expect(cleanAgentMaps(agent("a", { c: ["s2"] }, { s2: [] }), "s1").changed).toBe(false);
    expect(cleanAgentMaps(agent("a", undefined, null), "s1")).toEqual({ changed: false, categorySubcategories: {}, subcategoryServices: {} });
    expect(cleanAgentMaps(agent("a", ["s1"], "s1"), "s1").changed).toBe(false);
    expect(cleanAgentMaps(agent("a", { c: "s1" }, {}), "s1").changed).toBe(false);
  });
});

describe("planSubcategoryCleanup", () => {
  it("deactivates the subcategory when services exist and soft-deletes them", () => {
    const plan = planSubcategoryCleanup({ subcategoryId: "s1", serviceIds: ["v1", "v2", "v1"], agents: [agent("a1", { c: ["s1"] }, {}), agent("a2", { c: ["s9"] }, {})] });
    expect(plan.counts).toEqual({ services: 2, agents: 1, subcategory: "deactivate" });
    expect(plan.ops.map((o) => o.kind)).toEqual(["service-soft-delete", "service-soft-delete", "agent-update", "subcategory-deactivate"]);
  });
  it("deletes the subcategory when it has no services, and puts it last", () => {
    const plan = planSubcategoryCleanup({ subcategoryId: "s1", serviceIds: [], agents: [agent("a1", {}, { s1: [] })] });
    expect(plan.counts.subcategory).toBe("delete");
    expect(plan.ops.at(-1)).toEqual({ kind: "subcategory-delete", id: "s1" });
    expect(plan.ops).toHaveLength(2);
  });
  it("writes both agent maps like Flutter", () => {
    const plan = planSubcategoryCleanup({ subcategoryId: "s1", serviceIds: [], agents: [agent("a1", { c: ["s1", "s2"] }, undefined)] });
    expect(plan.ops[0]).toEqual({ kind: "agent-update", id: "a1", data: { categorySubcategories: { c: ["s2"] }, subcategoryServices: {} } });
  });
});

describe("chunking and execution", () => {
  it("chunks under the limit", () => {
    expect(chunkOps([], 3)).toEqual([]);
    expect(chunkOps([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(BATCH_LIMIT).toBeLessThan(500);
  });

  function fakeDb() {
    const batches: { updates: [string, unknown][]; deletes: string[]; commit: ReturnType<typeof vi.fn> }[] = [];
    const db: DbLike = {
      collection: (name) => ({ doc: (id) => `${name}/${id}` }),
      batch: () => {
        const b = { updates: [] as [string, unknown][], deletes: [] as string[], commit: vi.fn().mockResolvedValue(undefined) };
        batches.push(b);
        return { update: (ref, data) => b.updates.push([ref as string, data]), delete: (ref) => b.deletes.push(ref as string), commit: b.commit };
      },
    };
    return { db, batches };
  }

  it("executes 1200 services + agents + subcategory in batches of <= 450, subcategory last", async () => {
    const { db, batches } = fakeDb();
    const plan = planSubcategoryCleanup({
      subcategoryId: "s1",
      serviceIds: Array.from({ length: 1200 }, (_, i) => `v${i}`),
      agents: Array.from({ length: 60 }, (_, i) => agent(`a${i}`, { c: ["s1"] }, {})),
    });
    expect(plan.ops).toHaveLength(1261);
    const n = await executeCleanupPlan(db, plan);
    expect(n).toBe(3);
    expect(batches).toHaveLength(3);
    for (const b of batches) {
      expect(b.updates.length + b.deletes.length).toBeLessThanOrEqual(450);
      expect(b.commit).toHaveBeenCalledOnce();
    }
    expect(batches.reduce((s, b) => s + b.updates.length + b.deletes.length, 0)).toBe(1261);
    expect(batches[0].updates[0]).toEqual(["services/v0", { isDeleted: true }]);
    expect(batches.at(-1)!.updates.at(-1)).toEqual(["subcategories/s1", { is_active: false }]);
  });

  it("deletes the subcategory doc when no services", async () => {
    const { db, batches } = fakeDb();
    await executeCleanupPlan(db, planSubcategoryCleanup({ subcategoryId: "s1", serviceIds: [], agents: [] }));
    expect(batches[0].deletes).toEqual(["subcategories/s1"]);
  });

  it("stops at the first failing batch, leaving later ops (incl. the subcategory) untouched", async () => {
    const { db, batches } = fakeDb();
    const plan = planSubcategoryCleanup({ subcategoryId: "s1", serviceIds: Array.from({ length: 10 }, (_, i) => `v${i}`), agents: [] });
    const original = db.batch.bind(db);
    let calls = 0;
    db.batch = () => { const b = original(); if (++calls === 2) b.commit = vi.fn().mockRejectedValue(new Error("boom")); return b; };
    await expect(executeCleanupPlan(db, plan, 4)).rejects.toThrow("boom");
    expect(batches).toHaveLength(2);
    expect(batches[0].commit).toHaveBeenCalled();
  });
});
