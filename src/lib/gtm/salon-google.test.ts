import { describe, expect, it } from "vitest";
import { salonGoogleInputs } from "./salon-google";

describe("salonGoogleInputs", () => {
  it("prefers the linked prospect", () => {
    const r = salonGoogleInputs({ googleRating: 4.8, googleReviewCount: 30 }, 4.1, { googleRating: 3, googleReviewCount: 999 });
    expect(r).toEqual({ googleRating: 4.8, googleReviewCount: 30 });
  });
  it("falls back to the salon rating, then the breakdown", () => {
    expect(salonGoogleInputs(null, 4.2, { googleRating: 3.9, googleReviewCount: 12 })).toEqual({ googleRating: 4.2, googleReviewCount: 12 });
    expect(salonGoogleInputs(undefined, null, { googleRating: 3.9, googleReviewCount: 12 })).toEqual({ googleRating: 3.9, googleReviewCount: 12 });
  });
  it("falls back when the prospect has no Google data", () => {
    expect(salonGoogleInputs({ googleRating: null, googleReviewCount: null }, null, { googleReviewCount: 80 }).googleReviewCount).toBe(80);
  });
  it("ignores non-numeric breakdown values", () => {
    expect(salonGoogleInputs(null, null, { googleRating: "4.5", googleReviewCount: null })).toEqual({ googleRating: null, googleReviewCount: null });
  });
});
