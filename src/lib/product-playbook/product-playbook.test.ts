import { describe, expect, it } from "vitest";
import { GLAURA_PLANS, SYNC_OPTION_CENTS, formatEurCents } from "@/lib/pricing/catalog";
import { PRODUCT_MODULES, DIFFERENTIATORS, NEVER_PROMISE } from "./content";
import { allFeatures, planColumns, planLabel } from "./plans";
import { productPlaybookPromptContext } from "./prompt";

describe("planColumns", () => {
  it("prices every core plan from the pricing catalog", () => {
    const cols = planColumns();
    for (const plan of GLAURA_PLANS) {
      const col = cols.find((c) => c.key === plan.code);
      expect(col?.price).toContain(formatEurCents(plan.monthlyHtCents));
    }
    expect(cols.find((c) => c.key === "option_sync")?.price).toContain(formatEurCents(SYNC_OPTION_CENTS));
  });
});

describe("planLabel", () => {
  it("collapses all three core plans into one label", () => {
    expect(planLabel(["essentiel_v3", "salon_solo", "salon_v3"])).toBe("Toutes les offres");
  });
  it("lists only the matching plans otherwise", () => {
    expect(planLabel(["salon_v3"])).toBe("Salon équipe");
  });
  it("flags features with no plan", () => {
    expect(planLabel([])).toBe("À vérifier");
  });
});

describe("product playbook content", () => {
  it("has unique module and feature ids", () => {
    const moduleIds = PRODUCT_MODULES.map((m) => m.id);
    expect(new Set(moduleIds).size).toBe(moduleIds.length);
    const featureIds = allFeatures(PRODUCT_MODULES).map((f) => f.id);
    expect(new Set(featureIds).size).toBe(featureIds.length);
  });

  it("gives every module a pitch, a demo and at least one feature", () => {
    for (const m of PRODUCT_MODULES) {
      expect(m.pitch.length, m.id).toBeGreaterThan(20);
      expect(m.demo.length, m.id).toBeGreaterThan(0);
      expect(m.features.length, m.id).toBeGreaterThan(0);
    }
  });

  it("never hard-codes a euro price in the content (prices come from the catalog)", () => {
    const text = JSON.stringify({ PRODUCT_MODULES, DIFFERENTIATORS, NEVER_PROMISE });
    expect(text).not.toMatch(/\d+(,\d+)?\s?€/);
  });

  it("has a non-empty never-promise list and differentiators", () => {
    expect(NEVER_PROMISE.length).toBeGreaterThan(0);
    expect(DIFFERENTIATORS.length).toBeGreaterThan(0);
  });
});

describe("productPlaybookPromptContext", () => {
  it("includes module titles and excludes SOON features from sellable lists", () => {
    const ctx = productPlaybookPromptContext();
    for (const m of PRODUCT_MODULES) expect(ctx).toContain(m.title);
    const soon = allFeatures(PRODUCT_MODULES).filter((f) => f.status === "SOON");
    for (const f of soon) expect(ctx).toContain(`NE PAS VENDRE : ${f.name}`);
  });
});
