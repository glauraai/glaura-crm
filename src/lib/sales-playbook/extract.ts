import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { SearchDoc } from "@/lib/playbook-search/core";
import { parsePlaybook, renderPlaybookHtml, toPlainText, type PlaybookSection } from "./markdown";

// The sales playbook is a markdown file (src/content/playbook/playbook.md).
// Search, MENTOR and the /playbook page all read it, so updating the playbook
// is just replacing that file.

export const PLAYBOOK_DIR = path.join(process.cwd(), "src", "content", "playbook");
const PLAYBOOK_MD = path.join(PLAYBOOK_DIR, "playbook.md");

const OBJECTION_HEADER = /^\*\*([A-Z])\.\s+(.+?)\*\*\s*$/;

function kindFor(s: PlaybookSection): string {
  const t = s.title.toLowerCase();
  if (s.depth === 2) return s.id.startsWith("etape-") ? "Étape" : "Chapitre";
  if (t.startsWith("fiche récap")) return "Fiche récap";
  if (/script|phrases d'exemple|trame|barrages/.test(t)) return "Script";
  if (/erreurs fatales/.test(t)) return "Erreurs";
  if (/prix|formule/.test(t)) return "Tarifs";
  return "Méthode";
}

/** "Les objections majeures" holds one bold-titled block per objection (A., B., …). */
function majorObjectionDocs(s: PlaybookSection): SearchDoc[] {
  const docs: SearchDoc[] = [];
  let title = "";
  let lines: string[] = [];
  const flush = () => {
    if (title) docs.push({ key: `o:${s.id}:${docs.length}`, kind: "Objection", title, body: toPlainText(lines.join("\n")), section: s.chapter, href: `#${s.id}` });
    lines = [];
  };
  for (const line of s.body.split("\n")) {
    const m = line.match(OBJECTION_HEADER);
    if (m) {
      flush();
      title = toPlainText(m[2]);
    } else if (title) {
      lines.push(line);
    }
  }
  flush();
  return docs;
}

/** "Les objections du terrain, en bref" is a two-column table: objection | réponse. */
function tableObjectionDocs(s: PlaybookSection): SearchDoc[] {
  return s.body
    .split("\n")
    .filter((l) => l.startsWith("|") && !/^\|\s*:?-{3,}/.test(l))
    .slice(1)
    .map((row) => row.split(/(?<!\\)\|/).slice(1, -1).map((c) => toPlainText(c.trim())))
    .filter((cells) => cells.length >= 2 && cells[0])
    .map((cells, i) => ({ key: `o:${s.id}:${i}`, kind: "Objection", title: cells[0], body: cells[1], section: s.chapter, href: `#${s.id}` }));
}

function sectionDocs(s: PlaybookSection): SearchDoc[] {
  const docs: SearchDoc[] = [];
  const body = toPlainText(s.body);
  if (body) {
    const key = /composer-la-formule/.test(s.id) ? "pricing" : `s:${s.id}`;
    docs.push({ key, kind: kindFor(s), title: s.title, body, section: s.chapter, href: `#${s.id}` });
  }
  if (/objections-majeures/.test(s.id)) docs.push(...majorObjectionDocs(s));
  if (/objections-du-terrain/.test(s.id)) docs.push(...tableObjectionDocs(s));
  return docs;
}

export function salesPlaybookDocsFromMarkdown(markdown: string): SearchDoc[] {
  const { sections } = parsePlaybook(markdown);
  if (sections.length === 0) throw new Error("Sales playbook has no sections");
  return sections.flatMap(sectionDocs);
}

let cachedMarkdown: string | null = null;
function playbookMarkdown(): string {
  if (cachedMarkdown === null) cachedMarkdown = readFileSync(PLAYBOOK_MD, "utf8");
  return cachedMarkdown;
}

let cachedDocs: SearchDoc[] | null = null;
/** Search documents for the published sales playbook (read once per process). */
export function loadSalesPlaybookDocs(): SearchDoc[] {
  if (!cachedDocs) cachedDocs = salesPlaybookDocsFromMarkdown(playbookMarkdown());
  return cachedDocs;
}

export type PlaybookTocEntry = { id: string; title: string; depth: 2 | 3 };

let cachedPage: { title: string; html: string; toc: PlaybookTocEntry[] } | null = null;
/** Rendered HTML + table of contents for the /playbook page. */
export function loadSalesPlaybookPage() {
  if (!cachedPage) {
    const markdown = playbookMarkdown();
    const { title, sections } = parsePlaybook(markdown);
    const html = renderPlaybookHtml(markdown, {
      assetBase: "/playbook-files/",
      hasAsset: (file) => existsSync(path.join(PLAYBOOK_DIR, path.basename(file))),
    });
    const toc = sections.filter((s) => s.depth <= 3).map((s) => ({ id: s.id, title: s.title, depth: s.depth as 2 | 3 }));
    cachedPage = { title, html, toc };
  }
  return cachedPage;
}

/** Text of the sales playbook for the MENTOR system prompt. */
export function salesPlaybookPromptContext(): string {
  const { sections } = parsePlaybook(playbookMarkdown());
  return sections
    .map((s) => `${"#".repeat(s.depth)} ${s.title}\n${toPlainText(s.body)}`.trim())
    .join("\n\n");
}
