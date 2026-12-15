import { describe, expect, it } from "vitest";
import { PRODUCT_MODULES } from "./content";
import { queryTokens } from "@/lib/playbook-search/core";
import { formatSearchFallback, searchProductPlaybook } from "./search";

describe("queryTokens", () => {
  it("drops accents, stopwords and maps synonyms", () => {
    expect(queryTokens("Est-ce que la caisse est certifiée ?")).toEqual(["caisse", "certifiee"]);
    expect(queryTokens("Laura répond sur insta ?")).toEqual(["laura", "repond", "instagram"]);
  });
  it("returns nothing for an empty or stopword-only query", () => {
    expect(queryTokens("  ")).toEqual([]);
    expect(queryTokens("est-ce que c'est")).toEqual([]);
  });
});

describe("searchProductPlaybook", () => {
  it("finds Shopify first for a Shopify question", () => {
    const hits = searchProductPlaybook("Shopify c'est dispo ?", PRODUCT_MODULES);
    expect(hits[0]?.title).toBe("Connexion Shopify");
    expect(hits[0]?.href).toBe("#boutique");
  });

  it("finds the salon WhatsApp feature from an abbreviation", () => {
    const hits = searchProductPlaybook("comment connecter le wa du salon", PRODUCT_MODULES);
    expect(hits.map((h) => h.title)).toContain("WhatsApp du salon");
  });

  it("surfaces the NF525 product question for the till", () => {
    const hits = searchProductPlaybook("caisse NF525", PRODUCT_MODULES);
    expect(hits.some((h) => h.kind === "Question produit" && h.title.includes("NF525"))).toBe(true);
  });

  it("respects the limit and returns nothing for gibberish", () => {
    expect(searchProductPlaybook("laura", PRODUCT_MODULES, 2)).toHaveLength(2);
    expect(searchProductPlaybook("zzqx", PRODUCT_MODULES)).toEqual([]);
  });
});

describe("formatSearchFallback", () => {
  it("labels status so reps don't sell pilot features", () => {
    const text = formatSearchFallback(searchProductPlaybook("caisse", PRODUCT_MODULES));
    expect(text).toContain("Pilote");
  });
  it("explains when nothing matched", () => {
    expect(formatSearchFallback([])).toMatch(/rien trouvé/);
  });
});
