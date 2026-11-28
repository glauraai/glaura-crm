import { describe, expect, it } from "vitest";
import { buildChannelWhere, buildOriginWhere, isWebsiteOrigin, safeSalonsBackHref } from "./salons-filter";

describe("salons-filter website & provenance clauses", () => {
  it("validates safeSalonsBackHref and blocks external URLs", () => {
    expect(safeSalonsBackHref("/salons?origin=website&status=INTERESSE")).toBe("/salons?origin=website&status=INTERESSE");
    expect(safeSalonsBackHref("/salons")).toBe("/salons");
    expect(safeSalonsBackHref("https://evil.com")).toBe("/salons");
    expect(safeSalonsBackHref("//evil.com/salons")).toBe("/salons");
    expect(safeSalonsBackHref("/dashboard")).toBe("/salons");
    expect(safeSalonsBackHref(undefined)).toBe("/salons");
  });
  it("recognizes all website origin filter keys", () => {
    expect(isWebsiteOrigin("website")).toBe(true);
    expect(isWebsiteOrigin("website_pro")).toBe(true);
    expect(isWebsiteOrigin("website_laura")).toBe(true);
    expect(isWebsiteOrigin("website_callback")).toBe(true);
    expect(isWebsiteOrigin("scrape")).toBe(false);
    expect(isWebsiteOrigin(undefined)).toBe(false);
  });

  it("builds comprehensive OR filter for all website leads (/pro, /laura, callback)", () => {
    const where = buildOriginWhere("website");
    expect(where).toBeTruthy();
    const orClauses = (where as { OR: unknown[] }).OR;
    expect(orClauses.length).toBeGreaterThanOrEqual(7);
    expect(JSON.stringify(orClauses)).toContain("self_serve:");
    expect(JSON.stringify(orClauses)).toContain("laura_lead:");
    expect(JSON.stringify(orClauses)).toContain("laura_essai");
    expect(JSON.stringify(orClauses)).toContain("Rappel ");
    expect(JSON.stringify(orClauses)).toContain("Lead entrant");
  });

  it("returns null for unknown origin keys", () => {
    expect(buildOriginWhere("unknown")).toBeNull();
    expect(buildOriginWhere(undefined)).toBeNull();
  });

  it("builds acquisition channel filter clauses for Ads and Organic", () => {
    expect(buildChannelWhere("ads")).toEqual({ acquisitionChannel: "ADS" });
    expect(buildChannelWhere("organic")).toEqual({ acquisitionChannel: "ORGANIC" });
    expect(buildChannelWhere("other")).toBeNull();
    expect(buildChannelWhere(undefined)).toBeNull();
  });
});
