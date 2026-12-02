import { describe, expect, it } from "vitest";
import { isPlausibleMatch } from "./google-places";

describe("isPlausibleMatch", () => {
  it("keeps the existing token matches", () => {
    expect(isPlausibleMatch("Dozz Beauty", "DOZZ BEAUTY - Paris 20ème (75) Institut de beauté")).toBe(true);
    expect(isPlausibleMatch("Valerie Krief", "Krief Valérie")).toBe(true);
    expect(isPlausibleMatch("Belle Glamour Paris", "Lila Glam Lashes")).toBe(false);
  });

  it("matches an Instagram-style handle written as one word", () => {
    expect(isPlausibleMatch("Sbglowindustry", "Sb Glow Industry")).toBe(true);
    expect(isPlausibleMatch("Theglamfactory", "The Glam Factory")).toBe(true);
    expect(isPlausibleMatch("@goldbeautyesthetique40000", "Gold Beauty esthetique")).toBe(true);
    expect(isPlausibleMatch("Hairbys75008🌟", "HairbyS")).toBe(true);
    expect(isPlausibleMatch("Meiibeauty❄️", "MeïBeauty")).toBe(true);
    expect(isPlausibleMatch("Chezhasna78", "Chez Hasna")).toBe(true);
  });

  it("still rejects near-misses and placeholders", () => {
    expect(isPlausibleMatch("(unknown)", "unknowns")).toBe(false);
    expect(isPlausibleMatch("maison mulher", "Maison Muller")).toBe(false);
    expect(isPlausibleMatch("olh.nails", "Oh Nails")).toBe(false);
    expect(isPlausibleMatch("Meltbysoka", "Melt")).toBe(false);
    expect(isPlausibleMatch("HAIRBYST", "Mix Beauty Evry")).toBe(false);
  });
});
