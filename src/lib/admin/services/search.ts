import type { CategoryRow, SubcategoryRow } from "./types";

export const normalizeQuery = (q: string | undefined | null) => (q ?? "").toLowerCase().trim().slice(0, 100);

/** Approved subcategories created by admins (what Flutter lists under each category), newest first. */
export function adminApproved(subs: readonly SubcategoryRow[]): SubcategoryRow[] {
  return subs.filter((s) => s.isFromAdmin && s.status === "approved").sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export type CategoryGroup = { category: CategoryRow; subcategories: SubcategoryRow[] };

/**
 * Groups subcategories under their category. With a query, a category is kept when its own name
 * matches (all its subcategories shown) or when some subcategory name matches (only those shown).
 */
export function groupSubcategories(categories: readonly CategoryRow[], subs: readonly SubcategoryRow[], query: string): CategoryGroup[] {
  const q = normalizeQuery(query);
  const approved = adminApproved(subs);
  return categories.flatMap((category) => {
    const own = approved.filter((s) => s.categoryId === category.id);
    if (!q) return [{ category, subcategories: own }];
    if (category.name.toLowerCase().includes(q)) return [{ category, subcategories: own }];
    const matching = own.filter((s) => s.name.toLowerCase().includes(q));
    return matching.length > 0 ? [{ category, subcategories: matching }] : [];
  });
}

/** Ids of categories / subcategories whose name contains the query (used to find their services). */
export function matchingIds(categories: readonly CategoryRow[], subs: readonly SubcategoryRow[], query: string) {
  const q = normalizeQuery(query);
  if (!q) return { categoryIds: [], subcategoryIds: [] };
  return {
    categoryIds: categories.filter((c) => c.name.toLowerCase().includes(q)).map((c) => c.id),
    subcategoryIds: subs.filter((s) => s.name.toLowerCase().includes(q)).map((s) => s.id),
  };
}

/** Splits ids into Firestore `in` chunks (max 10 per query). */
export const chunkIn = <T,>(ids: readonly T[], size = 10): T[][] => Array.from({ length: Math.ceil(ids.length / size) }, (_, i) => ids.slice(i * size, i * size + size));
