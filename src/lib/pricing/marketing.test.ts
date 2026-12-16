import { describe, expect, it } from "vitest";
import { GLAURA_PLANS } from "./catalog";
import { MARKETING_ALLOWANCES, formatEurMicros, marketingAllowancePromptContext } from "./marketing";

describe("marketing allowances", () => {
  it("covers every Glaura plan exactly once", () => {
    expect(MARKETING_ALLOWANCES.map((a) => a.planCode).sort()).toEqual(GLAURA_PLANS.map((p) => p.code).sort());
  });

  it("formats micros as euros", () => {
    expect(formatEurMicros(70_000)).toBe("0,07 €");
  });

  it("gives MENTOR the quotas, the overage rate and the upgrade path", () => {
    const text = marketingAllowancePromptContext();
    expect(text).toContain("25 SMS");
    expect(text).toContain("100 SMS");
    expect(text).toContain("aucun envoi marketing inclus");
    expect(text).toContain("0,07 € HT");
    expect(text).toContain("pas de pack SMS");
  });
});
