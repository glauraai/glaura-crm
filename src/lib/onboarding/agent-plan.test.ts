import { describe, expect, it } from "vitest";
import { agentNamesToCreate } from "./account-model";

describe("agentNamesToCreate", () => {
  it("creates every real staff name on a fresh account", () => {
    expect(agentNamesToCreate(["Sabrina", "Tiffany"], 0, [])).toEqual(["Sabrina", "Tiffany"]);
  });

  it("skips staff that already exist (case/accent-insensitive) so a re-run adds no duplicates", () => {
    expect(agentNamesToCreate(["Sabrina", "Tiffany", "Louna"], 0, ["sabrina", " TIFFANY "])).toEqual(["Louna"]);
    expect(agentNamesToCreate(["Léa"], 0, ["Lea"])).toEqual([]);
  });

  it("dedupes and trims scraped names", () => {
    expect(agentNamesToCreate([" Sabrina ", "Sabrina", ""], 0, [])).toEqual(["Sabrina"]);
  });

  it("returns null (synthesize targetCount agents) only when no staff was found and the account has no agents", () => {
    expect(agentNamesToCreate([], 2, [])).toBeNull();
    expect(agentNamesToCreate([], 2, ["Awa"])).toEqual([]);
    expect(agentNamesToCreate([], 0, [])).toEqual([]);
  });
});
