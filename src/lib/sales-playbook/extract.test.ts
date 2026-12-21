import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { searchDocs } from "@/lib/playbook-search/core";
import { loadSalesPlaybookDocs, loadSalesPlaybookPage, salesPlaybookDocsFromMarkdown, salesPlaybookPromptContext } from "./extract";
import { parsePlaybook, renderPlaybookHtml, resolveAnchor, slugify, toPlainText } from "./markdown";

const MD = readFileSync(path.join(process.cwd(), "src", "content", "playbook", "playbook.md"), "utf8");

describe("playbook markdown parsing", () => {
  const { title, sections } = parsePlaybook(MD);
  const ids = sections.map((s) => s.id);

  it("reads the title and the six steps", () => {
    expect(title).toBe("Playbook de vente Glaura");
    for (let n = 1; n <= 6; n++) expect(ids).toContain(`etape-${n}`);
    for (const id of ["offre", "concurrence", "fondamentaux", "lexique", "fiche", "defis"]) expect(ids).toContain(id);
  });

  it("gives every section a unique id", () => {
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("resolves every in-document link to a real section", () => {
    const targets = [...new Set([...MD.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]))];
    const broken = targets.filter((t) => resolveAnchor(t, ids) === null);
    expect(broken).toEqual([]);
  });

  it("slugifies French headings", () => {
    expect(slugify("Négocier sans brader")).toBe("negocier-sans-brader");
    expect(slugify("Le marché en chiffres : sonner comme un·e expert·e")).toBe("le-marche-en-chiffres-sonner-comme-une-experte");
  });

  it("strips markdown to plain text", () => {
    expect(toPlainText("> **Toi :** voir [l'étape 2](#etape-2) \\+ 19 €")).toBe("Toi : voir l'étape 2 + 19 €");
  });
});

describe("playbook rendering", () => {
  const html = renderPlaybookHtml(MD, { assetBase: "/playbook-files/", hasAsset: () => false });

  it("adds heading ids and resolves truncated anchors", () => {
    expect(html).toContain('<h2 id="etape-4">');
    expect(html).toContain('href="#etape-4-negocier-sans-brader"');
    expect(html).not.toContain('href="#etape-3-laisser-la-curiosite-en-suspens-puis-les-autres-"');
  });

  it("opens external links in a new tab", () => {
    expect(html).toMatch(/href="https:\/\/www\.fiducial\.fr[^"]*" target="_blank" rel="noreferrer"/);
  });

  it("replaces missing images with their caption", () => {
    expect(html).not.toContain('src="drapeau-blanc.gif"');
    expect(html).toContain("[Image : Un chien étendu sur le dos qui agite un drapeau blanc]");
  });

  it("serves shipped images from the playbook files route", () => {
    const withAssets = renderPlaybookHtml(MD, { assetBase: "/playbook-files/", hasAsset: () => true });
    expect(withAssets).toContain('src="/playbook-files/drapeau-blanc.gif"');
  });

  it("builds a page with a table of contents", () => {
    const page = loadSalesPlaybookPage();
    expect(page.toc.filter((e) => e.depth === 2).length).toBeGreaterThanOrEqual(10);
  });
});

describe("sales playbook search docs", () => {
  const docs = loadSalesPlaybookDocs();

  it("extracts steps, scripts, objections and pricing", () => {
    const kinds = new Set(docs.map((d) => d.kind));
    for (const k of ["Objection", "Script", "Étape", "Tarifs", "Fiche récap"]) expect(kinds.has(k), k).toBe(true);
    expect(docs.filter((d) => d.kind === "Étape")).toHaveLength(6);
    expect(docs.filter((d) => d.kind === "Objection").length).toBeGreaterThanOrEqual(20);
  });

  it("has unique keys and anchors on every doc", () => {
    expect(new Set(docs.map((d) => d.key)).size).toBe(docs.length);
    expect(docs.every((d) => d.href?.startsWith("#"))).toBe(true);
  });

  it("uses the current catalog prices", () => {
    const pricing = docs.find((d) => d.key === "pricing")?.body ?? "";
    for (const price of ["14,90 €", "39 €", "79 €", "19 €"]) expect(pricing).toContain(price);
  });

  it("finds objections and closing scripts", () => {
    expect(searchDocs("c'est trop cher", docs).some((d) => d.kind === "Objection" && d.title.includes("trop cher"))).toBe(true);
    expect(searchDocs("je dois réfléchir", docs).some((d) => d.kind === "Objection")).toBe(true);
    expect(searchDocs("phrases closing", docs).some((d) => d.section.includes("Closing"))).toBe(true);
  });

  it("fails loudly on an empty playbook", () => {
    expect(() => salesPlaybookDocsFromMarkdown("")).toThrow(/no sections/);
  });

  it("builds a prompt context covering the whole playbook", () => {
    const ctx = salesPlaybookPromptContext();
    expect(ctx).toContain("## Étape 5 — Gestion des objections");
    expect(ctx).not.toContain("**");
  });
});
