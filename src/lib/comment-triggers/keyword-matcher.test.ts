import { expect, it } from "vitest";
import { matchKeywords } from "./keyword-matcher";

it("matches case-insensitively and ignores accents on both sides", () => {
  expect(matchKeywords("DEMO", ["démo"]).matched).toBe(true);
  expect(matchKeywords("Démo!!", ["demo"])).toEqual({ matched: true, matchedKeyword: "demo" });
  expect(matchKeywords("je veux une démo svp", ["DEMO"]).matched).toBe(true);
});
it("whole-word mode rejects partial words, partial mode accepts them", () => {
  expect(matchKeywords("demonstration", ["demo"]).matched).toBe(false);
  expect(matchKeywords("demonstration", ["demo"], false).matched).toBe(true);
});
it("ignores emojis and returns the first matching keyword", () => {
  expect(matchKeywords("🔥demo🔥", ["info", "demo"])).toEqual({ matched: true, matchedKeyword: "demo" });
});
it("does not match empty input or unrelated text", () => {
  expect(matchKeywords("", ["demo"]).matched).toBe(false);
  expect(matchKeywords("bravo", []).matched).toBe(false);
  expect(matchKeywords("super post", ["demo"]).matched).toBe(false);
});
