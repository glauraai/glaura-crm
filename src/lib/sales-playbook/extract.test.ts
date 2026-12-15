import { describe, expect, it } from "vitest";
import { searchDocs } from "@/lib/playbook-search/core";
import { extractSalesPlaybookData, loadSalesPlaybookDocs, salesPlaybookPromptContext } from "./extract";

describe("sales playbook extraction", () => {
  const docs = loadSalesPlaybookDocs();

  it("extracts objections, scripts, checklists and the 7 steps from the published HTML", () => {
    const kinds = new Set(docs.map((d) => d.kind));
    for (const k of ["Objection", "Script", "Checklist", "Étape", "Tarifs"]) expect(kinds.has(k), k).toBe(true);
    expect(docs.filter((d) => d.kind === "Étape")).toHaveLength(7);
    expect(docs.filter((d) => d.kind === "Objection").length).toBeGreaterThanOrEqual(10);
  });

  it("has unique keys", () => {
    expect(new Set(docs.map((d) => d.key)).size).toBe(docs.length);
  });

  it("uses the current catalog prices", () => {
    expect(docs.find((d) => d.key === "pricing")?.body).toContain("14,90 €");
  });

  it("finds the Planity objection and the closing script", () => {
    expect(searchDocs("elle a déjà Planity", docs)[0]?.title).toBe("« J'ai déjà Planity. »");
    expect(searchDocs("script closing", docs).some((d) => d.kind === "Script" && d.section.includes("Closing"))).toBe(true);
  });

  it("fails loudly when the data block is missing", () => {
    expect(() => extractSalesPlaybookData("<html></html>")).toThrow(/not found/);
  });

  it("builds a prompt context containing objections", () => {
    expect(salesPlaybookPromptContext()).toContain("[Objection");
  });
});
