import { describe, expect, it } from "vitest";
import { areaShortLabel } from "./area-label";

describe("areaShortLabel", () => {
  it("shows the Paris arrondissement number", () => {
    expect(areaShortLabel("75017")).toBe("17e");
    expect(areaShortLabel("75001")).toBe("1er");
    expect(areaShortLabel("75116")).toBe("16e");
    expect(areaShortLabel("Paris 11e")).toBe("11e");
    expect(areaShortLabel("11")).toBe("11e");
  });

  it("shows the department for postcodes outside Paris", () => {
    expect(areaShortLabel("92320")).toBe("92");
    expect(areaShortLabel("95100")).toBe("95");
  });

  it("falls back to the postcode found in the address", () => {
    expect(areaShortLabel(null, "13 Rue Gabriel Peri, 92320 Châtillon")).toBe("92");
    expect(areaShortLabel("", "5 rue X 75017 Paris")).toBe("17e");
  });

  it("keeps short free-text zones and drops empty values", () => {
    expect(areaShortLabel("Marais")).toBe("Marais");
    expect(areaShortLabel(null, null)).toBeNull();
    expect(areaShortLabel("   ", "no postcode here")).toBeNull();
  });
});
