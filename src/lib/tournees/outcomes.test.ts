import { expect, it } from "vitest";
import { TOUR_OUTCOMES, tourProgress } from "./outcomes";

it("exposes the outcome labels", () => {
  expect(TOUR_OUTCOMES.RDV_PRIS).toBe("RDV pris");
  expect(Object.keys(TOUR_OUTCOMES)).toHaveLength(6);
});
it("computes progress", () => {
  const p = tourProgress([
    { status: "FAIT", outcome: "RDV_PRIS" }, { status: "FAIT", outcome: "REFUS" }, { status: "FAIT", outcome: "RDV_PRIS" },
    { status: "FAIT", outcome: null }, { status: "PASSE", outcome: null }, { status: "A_FAIRE", outcome: null },
  ]);
  expect(p).toEqual({ total: 6, done: 4, skipped: 1, remaining: 1, byOutcome: { RDV_PRIS: 2, REFUS: 1 } });
});
