import { describe, expect, it } from "vitest";
import { computeMove, nextSortOrder, sortCategories } from "./reorder";

const c = (id: string, sortOrder: number, createdAtMs = 0) => ({ id, sortOrder, createdAtMs });

describe("reorder", () => {
  it("sorts by sortOrder then createdAt", () => {
    expect(sortCategories([c("b", 1, 5), c("a", 1, 1), c("z", 0, 9)]).map((x) => x.id)).toEqual(["z", "a", "b"]);
  });
  it("computes next sortOrder", () => {
    expect(nextSortOrder([])).toBe(0);
    expect(nextSortOrder([{ sortOrder: 3 }, { sortOrder: 1 }])).toBe(4);
  });
  it("swaps neighbours and returns only changed docs", () => {
    expect(computeMove([c("a", 0), c("b", 1), c("c", 2)], "b", "up")).toEqual([{ id: "b", sortOrder: 0 }, { id: "a", sortOrder: 1 }]);
    expect(computeMove([c("a", 0), c("b", 1), c("c", 2)], "b", "down")).toEqual([{ id: "c", sortOrder: 1 }, { id: "b", sortOrder: 2 }]);
  });
  it("renumbers gaps and duplicates to 0..n-1", () => {
    const r = computeMove([c("a", 5, 1), c("b", 5, 2), c("c", 9, 3)], "c", "up");
    expect(r).toEqual([{ id: "a", sortOrder: 0 }, { id: "c", sortOrder: 1 }, { id: "b", sortOrder: 2 }]);
  });
  it("is a no-op at the edges or for unknown ids", () => {
    const list = [c("a", 0), c("b", 1)];
    expect(computeMove(list, "a", "up")).toEqual([]);
    expect(computeMove(list, "b", "down")).toEqual([]);
    expect(computeMove(list, "nope", "up")).toEqual([]);
  });
});
