import { describe, expect, it } from "vitest";
import { planTierAssignments, startOfParisDay, tasksForTier, type TierCandidate } from "./tier-assignment";

const cand = (id: string, tier: string): TierCandidate => ({ id, kind: "prospect", tier });
const caps = { founder: 10, rep: 15 };

describe("planTierAssignments", () => {
  it("routes S lanes to founders, A lanes to reps and never B/C/D", () => {
    const plan = planTierAssignments({
      candidates: [cand("1", "S"), cand("2", "S_A_SOURCER"), cand("3", "A"), cand("4", "A_SOURCER"), cand("5", "B"), cand("6", "C"), cand("7", "D")],
      founders: ["f1"],
      reps: ["r1"],
      alreadyRoutedToday: {},
      caps,
    });
    expect(plan.map((p) => [p.candidateId, p.userId])).toEqual([["1", "f1"], ["2", "f1"], ["3", "r1"], ["4", "r1"]]);
  });

  it("distributes to the least-loaded user, ties by stable order", () => {
    const plan = planTierAssignments({
      candidates: [cand("1", "A"), cand("2", "A"), cand("3", "A"), cand("4", "A")],
      founders: [],
      reps: ["r1", "r2", "r3"],
      alreadyRoutedToday: { r1: 2, r2: 0, r3: 1 },
      caps,
    });
    expect(plan.map((p) => p.userId)).toEqual(["r2", "r2", "r3", "r1"]);
  });

  it("respects the daily caps", () => {
    // f1 has 1 slot left, f2 has 2: only 3 of the 5 candidates fit.
    const plan = planTierAssignments({
      candidates: [cand("1", "S"), cand("2", "S"), cand("3", "S"), cand("4", "S"), cand("5", "S")],
      founders: ["f1", "f2"],
      reps: [],
      alreadyRoutedToday: { f1: 1 },
      caps: { founder: 2, rep: 15 },
    });
    expect(plan.map((p) => p.userId)).toEqual(["f2", "f1", "f2"]);
  });

  it("assigns nothing for a lane with no users", () => {
    const plan = planTierAssignments({
      candidates: [cand("1", "S"), cand("2", "A")],
      founders: [],
      reps: ["r1"],
      alreadyRoutedToday: {},
      caps,
    });
    expect(plan.map((p) => p.candidateId)).toEqual(["2"]);
  });
});

describe("tasksForTier", () => {
  it("S creates one 48h task", () => {
    expect(tasksForTier("S", "Salon X")).toEqual([{ title: "[S] Appeler / visiter Salon X sous 48 h", dueInDays: 2 }]);
  });

  it("A creates the 3-step sequence", () => {
    const t = tasksForTier("A", "Salon X");
    expect(t.map((x) => x.dueInDays)).toEqual([1, 4, 10]);
    expect(t[0].title.startsWith("[A · 1/3]")).toBe(true);
  });

  it("SOURCER tiers prepend a sourcing task", () => {
    const s = tasksForTier("S_A_SOURCER", "Salon X");
    expect(s).toHaveLength(2);
    expect(s[0]).toEqual({ title: "[Sourcing] Trouver le contact décideur — Salon X", dueInDays: 1 });
    expect(tasksForTier("A_SOURCER", "Salon X")).toHaveLength(4);
  });

  it("B/C/D have no tasks", () => {
    for (const t of ["B", "C", "D"]) expect(tasksForTier(t, "Salon X")).toEqual([]);
  });
});

describe("startOfParisDay", () => {
  it("returns Paris midnight", () => {
    expect(startOfParisDay(new Date("2026-12-11T10:30:15Z")).toISOString()).toBe("2026-12-10T23:00:00.000Z");
  });
});
