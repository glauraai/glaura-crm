export type Orderable = { id: string; sortOrder: number; createdAtMs: number };
export type SortUpdate = { id: string; sortOrder: number };

/** Flutter's ordering: sortOrder ascending, ties broken by createdAt ascending. */
export function sortCategories<T extends Orderable>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs);
}

/** Next sortOrder for a new category: max + 1 (0 when empty), like Flutter. */
export function nextSortOrder(items: readonly Pick<Orderable, "sortOrder">[]): number {
  return items.reduce((m, c) => Math.max(m, c.sortOrder), -1) + 1;
}

/**
 * Moves one category a step up/down and renumbers the whole list 0..n-1 (as Flutter
 * does on reorder). Returns only the docs whose sortOrder actually changes; empty
 * when the id is unknown or already at the edge.
 */
export function computeMove(items: readonly Orderable[], id: string, direction: "up" | "down"): SortUpdate[] {
  const sorted = sortCategories(items);
  const from = sorted.findIndex((c) => c.id === id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= sorted.length) return [];
  const next = [...sorted];
  [next[from], next[to]] = [next[to], next[from]];
  return next.flatMap((c, i) => (c.sortOrder === i ? [] : [{ id: c.id, sortOrder: i }]));
}
