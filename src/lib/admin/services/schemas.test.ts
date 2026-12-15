import { describe, expect, it } from "vitest";
import { addSubcategorySchema, createCategorySchema, deleteSubcategorySchema, moveCategorySchema, rejectSubcategorySchema, setCategoryActiveSchema } from "./schemas";

describe("schemas", () => {
  it("trims and bounds names", () => {
    expect(createCategorySchema.parse({ name: "  Coiffure " }).name).toBe("Coiffure");
    expect(createCategorySchema.safeParse({ name: "   " }).success).toBe(false);
    expect(createCategorySchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(addSubcategorySchema.safeParse({ categoryId: "", name: "a" }).success).toBe(false);
  });
  it("parses boolean and direction fields", () => {
    expect(setCategoryActiveSchema.parse({ categoryId: "c", active: "false" }).active).toBe(false);
    expect(setCategoryActiveSchema.safeParse({ categoryId: "c", active: "yes" }).success).toBe(false);
    expect(moveCategorySchema.safeParse({ categoryId: "c", direction: "left" }).success).toBe(false);
  });
  it("requires a rejection reason and a typed confirmation", () => {
    expect(rejectSubcategorySchema.safeParse({ subcategoryId: "s", reason: "  " }).success).toBe(false);
    expect(rejectSubcategorySchema.parse({ subcategoryId: "s", reason: " Doublon " }).reason).toBe("Doublon");
    expect(deleteSubcategorySchema.safeParse({ subcategoryId: "s", confirmName: "" }).success).toBe(false);
  });
});
