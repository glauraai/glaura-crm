import { describe, expect, it } from "vitest";
import { areaLabel, areaSearchClauses, prospectAreaSearchClauses } from "./area-label";

describe("areaLabel", () => {
  it("shows the full postcode", () => {
    expect(areaLabel("75017")).toBe("75017");
    expect(areaLabel("75116")).toBe("75116");
    expect(areaLabel("92320")).toBe("92320");
  });

  it("turns an arrondissement into its postcode", () => {
    expect(areaLabel("Paris 11e")).toBe("75011");
    expect(areaLabel("1er")).toBe("75001");
    expect(areaLabel("6")).toBe("75006");
  });

  it("falls back to the postcode found in the address", () => {
    expect(areaLabel(null, "13 Rue Gabriel Peri, 92320 Châtillon")).toBe("92320");
    expect(areaLabel("", "5 rue X 75017 Paris")).toBe("75017");
  });

  it("keeps short free-text zones and drops empty values", () => {
    expect(areaLabel("94")).toBe("94");
    expect(areaLabel("Marais")).toBe("Marais");
    expect(areaLabel(null, null)).toBeNull();
    expect(areaLabel("   ", "no postcode here")).toBeNull();
  });
});

describe("areaSearchClauses", () => {
  it("matches a postcode on the arrondissement field and the address", () => {
    expect(areaSearchClauses("75006")).toEqual([
      { arrondissement: { in: ["75006"] } },
      { address: { contains: "75006" } },
    ]);
  });

  it("reads an arrondissement typed as a number or with a suffix", () => {
    for (const q of ["6", "6e", "6ème", "Paris 6", "6e arrondissement"]) {
      expect(areaSearchClauses(q)[0]).toEqual({ arrondissement: { in: ["75006"] } });
    }
  });

  it("covers both postcodes of the 16th", () => {
    expect(areaSearchClauses("16e")[0]).toEqual({ arrondissement: { in: ["75016", "75116"] } });
    expect(areaSearchClauses("75116")[0]).toEqual({ arrondissement: { in: ["75016", "75116"] } });
  });

  it("matches a whole department by prefix", () => {
    expect(areaSearchClauses("92")).toEqual([
      { arrondissement: { startsWith: "92" } },
    ]);
  });

  it("ignores anything that is not an area", () => {
    expect(areaSearchClauses("Salon Kim")).toEqual([]);
    expect(areaSearchClauses("06 62 15 20 68")).toEqual([]);
    expect(areaSearchClauses("")).toEqual([]);
  });
});

describe("prospectAreaSearchClauses", () => {
  it("matches the prospect postcode and address", () => {
    expect(prospectAreaSearchClauses("6e")).toEqual([
      { postalCode: { in: ["75006"] } },
      { address: { contains: "75006" } },
    ]);
  });

  it("matches a whole department by postcode prefix", () => {
    expect(prospectAreaSearchClauses("92")).toEqual([{ postalCode: { startsWith: "92" } }]);
  });

  it("ignores anything that is not an area", () => {
    expect(prospectAreaSearchClauses("Lucie")).toEqual([]);
  });
});
