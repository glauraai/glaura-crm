import { describe, expect, it } from "vitest";
import { parseReportSuggestion } from "./report-suggestion";

const base = { stage: "DEVIS_ENVOYE", nextTask: { title: "Envoyer le devis", dueInDays: 2 }, summary: "Intéressée." };

describe("parseReportSuggestion", () => {
  it("accepts a valid suggestion", () => {
    expect(parseReportSuggestion(base)).toEqual({
      stage: "DEVIS_ENVOYE",
      lossReason: undefined,
      nextTask: { title: "Envoyer le devis", dueInDays: 2 },
      summary: "Intéressée.",
    });
  });

  it("clamps dueInDays between 0 and 60", () => {
    expect(parseReportSuggestion({ ...base, nextTask: { title: "x", dueInDays: 400 } })?.nextTask?.dueInDays).toBe(60);
    expect(parseReportSuggestion({ ...base, nextTask: { title: "x", dueInDays: -3 } })?.nextTask?.dueInDays).toBe(0);
    expect(parseReportSuggestion({ ...base, nextTask: { title: "x", dueInDays: 2.6 } })?.nextTask?.dueInDays).toBe(3);
  });

  it("rejects an unknown stage", () => {
    expect(parseReportSuggestion({ ...base, stage: "NOPE" })).toBeNull();
  });

  it("requires a loss reason for PERDU", () => {
    expect(parseReportSuggestion({ ...base, stage: "PERDU", nextTask: null })).toBeNull();
    expect(parseReportSuggestion({ ...base, stage: "PERDU", lossReason: "  ", nextTask: null })).toBeNull();
    expect(parseReportSuggestion({ ...base, stage: "PERDU", lossReason: "Trop cher", nextTask: null })?.lossReason).toBe("Trop cher");
  });

  it("drops loss reason for other stages and accepts a null task", () => {
    const r = parseReportSuggestion({ ...base, lossReason: "x", nextTask: null });
    expect(r?.lossReason).toBeUndefined();
    expect(r?.nextTask).toBeNull();
  });

  it("returns null for garbage", () => {
    expect(parseReportSuggestion("x")).toBeNull();
    expect(parseReportSuggestion({ ...base, summary: 3 })).toBeNull();
  });
});
