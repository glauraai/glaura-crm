import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import type { SearchDoc } from "@/lib/playbook-search/core";

// The sales playbook is a static design export (src/content/playbook/index.html)
// whose content lives in JS literals (PRICING, CATS, OBJ, CH). We evaluate just
// that data block in an empty sandbox so search and MENTOR stay in sync with
// whatever is published, without hand-copying the text.

const PLAYBOOK_HTML = path.join(process.cwd(), "src", "content", "playbook", "index.html");
const START = "const PRICING";
const END = "const LABELS";

type RawBlock = {
  type: string;
  label?: string;
  title?: string;
  text?: string;
  items?: unknown[];
  scripts?: { title: string; text: string; warn?: string }[];
};
type RawChapter = { id: string; num: string; title: string; hero?: string; goal: string; blocks: RawBlock[] };
type RawObjection = { id: string; cat: string; q: string; a: string; goal: string };
type RawData = {
  PRICING: { name: string; monthly: string; annual: string }[];
  CATS: { id: string; label: string }[];
  OBJ: RawObjection[];
  CH: RawChapter[];
};

export function extractSalesPlaybookData(html: string): RawData {
  const start = html.indexOf(START);
  const end = html.indexOf(END, start);
  if (start < 0 || end < 0) throw new Error("Sales playbook data block not found in index.html");
  const code = `${html.slice(start, end)}\n({ PRICING, CATS, OBJ, CH });`;
  return vm.runInNewContext(code, Object.create(null), { timeout: 200 }) as RawData;
}

function itemText(item: unknown): string {
  if (typeof item === "string") return item;
  if (item && typeof item === "object") {
    const o = item as Record<string, unknown>;
    if (o.situation) return `${o.situation} → ${o.angle}`;
    if (o.time) return `${o.time} : ${o.text}`;
  }
  return "";
}

function chapterDocs(c: RawChapter): SearchDoc[] {
  const section = `${c.num} · ${c.title}`;
  const docs: SearchDoc[] = [{ key: `c:${c.id}`, kind: "Étape", title: c.hero ?? c.title, body: c.goal, section }];
  c.blocks.forEach((b, i) => {
    if (b.type === "scenarios") {
      b.scripts?.forEach((s, k) => docs.push({ key: `s:${c.id}:${i}:${k}`, kind: "Script", title: s.title, body: s.warn ? `${s.text}\n⚠ ${s.warn}` : s.text, section }));
    } else if (b.type === "script" && b.text) {
      docs.push({ key: `s:${c.id}:${i}`, kind: "Script", title: b.title ?? b.label ?? "Script", body: b.text, section });
    } else if (b.items?.length && b.type !== "wow") {
      const kind = b.type === "checklist" ? "Checklist" : "Méthode";
      docs.push({ key: `b:${c.id}:${i}`, kind, title: b.label ?? c.title, body: b.items.map((x) => `• ${itemText(x)}`).join("\n"), section });
    } else if (["quote", "callout", "note", "tip", "obtain"].includes(b.type) && b.text) {
      docs.push({ key: `t:${c.id}:${i}`, kind: "Conseil", title: b.label ?? c.title, body: b.text, section });
    }
  });
  return docs;
}

export function salesPlaybookDocs(data: RawData): SearchDoc[] {
  const objections = data.OBJ.map((o) => ({
    key: `o:${o.id}`,
    kind: "Objection",
    title: `« ${o.q} »`,
    body: `${o.a}\n→ Objectif : ${o.goal}`,
    section: data.CATS.find((c) => c.id === o.cat)?.label ?? "Objections",
  }));
  const pricing = {
    key: "pricing",
    kind: "Tarifs",
    title: "Tarifs actuels",
    body: data.PRICING.map((p) => `• ${p.name} : ${p.monthly} HT/mois · annuel ${p.annual}`).join("\n"),
    section: "06 · Closing & suivi",
  };
  return [...objections, ...data.CH.flatMap(chapterDocs), pricing];
}

let cached: SearchDoc[] | null = null;

/** Search documents for the published sales playbook (read once per process). */
export function loadSalesPlaybookDocs(): SearchDoc[] {
  if (!cached) cached = salesPlaybookDocs(extractSalesPlaybookData(readFileSync(PLAYBOOK_HTML, "utf8")));
  return cached;
}

/** Compact text of the sales playbook for the MENTOR system prompt. */
export function salesPlaybookPromptContext(): string {
  return loadSalesPlaybookDocs()
    .map((d) => `[${d.kind} · ${d.section}] ${d.title}\n${d.body}`)
    .join("\n\n");
}
