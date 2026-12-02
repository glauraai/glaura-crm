import { describe, expect, it } from "vitest";
import { canClaimProspect } from "./claim-gate";

const rep = { role: "COMMERCIAL" };

describe("canClaimProspect", () => {
  it("lets commercials claim A and B only", () => {
    expect(canClaimProspect(rep, { gtmPriority: "A" })).toBe(true);
    expect(canClaimProspect(rep, { gtmPriority: "B" })).toBe(true);
    for (const p of ["C", "A_QUALIFIER", "CHAINE", "HORS_CIBLE", "EXCLU", null, undefined]) {
      expect(canClaimProspect(rep, { gtmPriority: p })).toBe(false);
    }
  });
  it("lets commercials claim inbound leads", () => {
    expect(canClaimProspect(rep, { gtmPriority: "C", gtmScoreBreakdown: { timingFlags: ["Lead entrant"] } })).toBe(true);
  });
  it("lets managers and admins claim anything", () => {
    expect(canClaimProspect({ role: "MANAGER" }, { gtmPriority: "C" })).toBe(true);
    expect(canClaimProspect({ role: "ADMIN" }, { gtmPriority: null })).toBe(true);
  });
});
