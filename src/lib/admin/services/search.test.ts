import { describe, expect, it } from "vitest";
import { adminApproved, chunkIn, groupSubcategories, matchingIds, normalizeQuery } from "./search";
import type { CategoryRow, SubcategoryRow } from "./types";

const cat = (id: string, name: string): CategoryRow => ({ id, name, imageUrl: "", isActive: true, sortOrder: 0, createdAtMs: 0, serviceCount: 0 });
const sub = (id: string, name: string, categoryId: string, o: Partial<SubcategoryRow> = {}): SubcategoryRow => ({
  id, name, categoryId, categoryName: "", isActive: true, status: "approved", rejectionReason: null, isFromAdmin: true, createdAtMs: 0, requestedAtMs: null, requestedUserName: null, ...o,
});
const cats = [cat("c1", "Coiffure"), cat("c2", "Ongles")];
const subs = [sub("s1", "Coupe femme", "c1", { createdAtMs: 1 }), sub("s2", "Balayage", "c1", { createdAtMs: 2 }), sub("s3", "Gel", "c2"), sub("s4", "Demande", "c2", { status: "requested" }), sub("s5", "Salon", "c2", { isFromAdmin: false })];

describe("search", () => {
  it("lists only approved admin subcategories, newest first", () => {
    expect(adminApproved(subs).map((s) => s.id)).toEqual(["s2", "s1", "s3"]);
  });
  it("groups without query", () => {
    expect(groupSubcategories(cats, subs, "").map((g) => g.subcategories.length)).toEqual([2, 1]);
  });
  it("keeps a category matching by name with all subs, else only matching subs", () => {
    expect(groupSubcategories(cats, subs, "COIF")[0].subcategories).toHaveLength(2);
    const g = groupSubcategories(cats, subs, "gel");
    expect(g).toHaveLength(1);
    expect(g[0].category.id).toBe("c2");
    expect(groupSubcategories(cats, subs, "zzz")).toEqual([]);
  });
  it("finds matching ids across all subcategories", () => {
    expect(matchingIds(cats, subs, " Demande ")).toEqual({ categoryIds: [], subcategoryIds: ["s4"] });
    expect(matchingIds(cats, subs, "")).toEqual({ categoryIds: [], subcategoryIds: [] });
  });
  it("normalizes and chunks", () => {
    expect(normalizeQuery("  ÉCLAT ")).toBe("éclat");
    expect(chunkIn(Array.from({ length: 23 }, (_, i) => i)).map((c) => c.length)).toEqual([10, 10, 3]);
  });
});
