import { describe, expect, it } from "vitest";
import { computeRepScorecard, countWorkingDays, paceStatus } from "./scorecard";

const d = (s: string) => new Date(`${s}T10:00:00Z`);
const period = { from: d("2026-12-01"), to: d("2026-12-08") }; // Tue 1 .. Mon 7 (exclusive 8)
const now = d("2026-12-04"); // Fri

const act = (o: Partial<Parameters<typeof computeRepScorecard>[0]["activities"][number]>) => ({
  userId: "r1", salonId: "s1", type: "APPEL", source: "MANUAL", createdAt: d("2026-12-02"), gtmPriority: "C", ...o,
});

describe("countWorkingDays", () => {
  it("counts Mon-Fri only, end exclusive", () => {
    expect(countWorkingDays(d("2026-12-01"), d("2026-12-08"))).toBe(5);
    expect(countWorkingDays(d("2026-12-05"), d("2026-12-07"))).toBe(0);
  });
});

describe("paceStatus", () => {
  it("green / amber / red", () => {
    expect(paceStatus(10, 10)).toBe("green");
    expect(paceStatus(8, 10)).toBe("amber");
    expect(paceStatus(7, 10)).toBe("red");
    expect(paceStatus(0, 0)).toBe("green");
  });
});

describe("computeRepScorecard", () => {
  const base = { transitions: [], signedSalons: [], focusSalonIds: {}, period, now, repIds: ["r1", "r2"] };

  it("excludes SYSTEM and NOTE activities and dedupes new contacts by salon", () => {
    const res = computeRepScorecard({
      ...base,
      activities: [
        act({}), act({ createdAt: d("2026-12-03") }), act({ salonId: "s2", type: "EMAIL" }),
        act({ salonId: "s3", source: "SYSTEM" }), act({ salonId: "s4", type: "NOTE" }),
      ],
    });
    expect(res.find((r) => r.userId === "r1")!.newContacts).toBe(2);
    expect(res.find((r) => r.userId === "r2")!.newContacts).toBe(0);
  });

  it("does not count a salon already contacted before the period as new", () => {
    const res = computeRepScorecard({
      ...base,
      activities: [act({}), act({ salonId: "s9", createdAt: d("2026-11-20") }), act({ salonId: "s9" })],
      priorContacts: [{ userId: "r1", salonId: "s9" }],
    });
    expect(res[0].newContacts).toBe(1);
  });

  it("counts R1 transitions and dedupes signatures by salon", () => {
    const res = computeRepScorecard({
      ...base,
      activities: [],
      transitions: [
        { toStage: "R1_PROGRAMME", changedById: "r1", createdAt: d("2026-12-02") },
        { toStage: "R1_EFFECTUE", changedById: "r1", createdAt: d("2026-12-03") },
        { toStage: "R1_EFFECTUE", changedById: "r2", createdAt: d("2026-12-03") },
        { toStage: "R1_EFFECTUE", changedById: "r1", createdAt: d("2026-11-03") },
      ],
      signedSalons: [
        { salonId: "s1", repId: "r1", signedAt: d("2026-12-03") },
        { salonId: "s1", repId: "r1", signedAt: d("2026-12-03") },
        { salonId: "s2", repId: "r1", signedAt: d("2026-12-03") },
        { salonId: "s3", repId: "r1", signedAt: d("2026-10-03") },
      ],
    });
    const r1 = res[0];
    expect([r1.r1Booked, r1.r1Done, r1.signed]).toEqual([1, 1, 2]);
    expect(res[1].r1Done).toBe(1);
  });

  it("computes focus and best-account shares", () => {
    const res = computeRepScorecard({
      ...base,
      focusSalonIds: { r1: ["s2"] },
      activities: [
        act({ salonId: "s1", gtmPriority: "A" }),
        act({ salonId: "s2", gtmPriority: "C" }),
        act({ salonId: "s3", gtmPriority: "C" }),
        act({ salonId: "s4", gtmPriority: "B" }),
      ],
    });
    expect(res[0].bestAccountSharePct).toBe(50);
    expect(res[0].focusSharePct).toBe(75);
    expect(res[1].focusSharePct).toBe(0);
  });

  it("projects month-end signatures from working days", () => {
    // Dec 2026: 23 working days. 5 elapsed (Dec 1-4 plus... now=Fri Dec 4 => 4 days)
    const res = computeRepScorecard({
      ...base,
      activities: [],
      period: { from: d("2026-12-01"), to: d("2027-01-01") },
      signedSalons: [{ salonId: "s1", repId: "r1", signedAt: d("2026-12-02") }, { salonId: "s2", repId: "r1", signedAt: d("2026-12-03") }],
    });
    expect(res[0].projectedSignatures).toBeCloseTo((2 / 4) * 23, 5);
    expect(res[0].signaturesStatus).toBe("red");
  });
});
