import { describe, expect, it } from "vitest";
import { planEvenSplit, type SplitSalon } from "./split";

function salons(n: number): SplitSalon[] {
  const prios = ["A", "B", "C", "A_QUALIFIER"];
  return Array.from({ length: n }, (_, i) => ({
    id: `s${String(i).padStart(3, "0")}`,
    gtmPriority: prios[i % prios.length],
    gtmScore: (i * 7) % 100,
  }));
}

describe("planEvenSplit", () => {
  it("splits an even count equally", () => {
    const plan = planEvenSplit(salons(10), ["a", "b"]);
    expect(plan.summary.a.count).toBe(5);
    expect(plan.summary.b.count).toBe(5);
    expect(plan.assignments).toHaveLength(10);
  });

  it("splits an odd count within one", () => {
    const plan = planEvenSplit(salons(11), ["a", "b"]);
    expect(Math.abs(plan.summary.a.count - plan.summary.b.count)).toBe(1);
  });

  it("balances score sums within the max single score", () => {
    const input = salons(101);
    const plan = planEvenSplit(input, ["a", "b"]);
    const max = Math.max(...input.map((s) => s.gtmScore ?? 0));
    expect(Math.abs(plan.summary.a.scoreSum - plan.summary.b.scoreSum)).toBeLessThanOrEqual(max);
  });

  it("is deterministic regardless of input order", () => {
    const input = salons(30);
    const a = planEvenSplit(input, ["a", "b"]);
    const b = planEvenSplit([...input].reverse(), ["a", "b"]);
    expect(b.assignments).toEqual(a.assignments);
  });

  it("does not mutate the input", () => {
    const input = salons(5);
    const copy = [...input];
    planEvenSplit(input, ["a", "b"]);
    expect(input).toEqual(copy);
  });

  it("counts priorities per rep", () => {
    const plan = planEvenSplit(salons(8), ["a", "b"]);
    const total = Object.values(plan.summary.a.countByPriority).reduce((x, y) => x + y, 0);
    expect(total).toBe(plan.summary.a.count);
  });

  it("handles empty input", () => {
    const plan = planEvenSplit([], ["a", "b"]);
    expect(plan.assignments).toEqual([]);
    expect(plan.summary.a.count).toBe(0);
  });

  it("rejects no reps", () => {
    expect(() => planEvenSplit(salons(3), [])).toThrow();
  });

  it("gives everything to a single rep", () => {
    const plan = planEvenSplit(salons(3), ["a"]);
    expect(plan.summary.a.count).toBe(3);
  });
});
