import { Marked, type Token, type Tokens } from "marked";

// The sales playbook is a single markdown file (src/content/playbook/playbook.md)
// written by the sales lead. This module turns it into headed sections with
// stable anchors (the file links to them, e.g. "#etape-4-negocier-sans-brader")
// and renders it to HTML for the /playbook page.

export type PlaybookSection = {
  id: string;
  depth: 2 | 3 | 4;
  title: string;
  /** Title of the enclosing ## chapter (itself for a chapter). */
  chapter: string;
  /** Raw markdown between this heading and the next heading of any level. */
  body: string;
};

export type ParsedPlaybook = {
  title: string;
  sections: PlaybookSection[];
};

// Chapter anchors used by the in-document links ("[l'étape 2](#etape-2)").
const CHAPTER_IDS: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^ce-qu-on-vend/, "offre"],
  [/^face-a-la-concurrence/, "concurrence"],
  [/^les-fondamentaux/, "fondamentaux"],
  [/^etape-(\d+)/, (m) => `etape-${m[1]}`],
];

// Appendix blocks are linked by a short name ("#lexique", "#fiche", "#defis").
const APPENDIX_IDS: [RegExp, string][] = [
  [/^lexique/, "lexique"],
  [/^fiche-reflexe/, "fiche"],
  [/^les-defis/, "defis"],
];

export function slugify(text: string): string {
  return text
    .replace(/\\/g, "")
    .replace(/·/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function unescapeMd(text: string): string {
  return text.replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, "$1").trim();
}

function chapterId(slug: string): string {
  for (const [re, id] of CHAPTER_IDS) {
    const m = slug.match(re);
    if (m) return typeof id === "string" ? id : id(m);
  }
  return slug;
}

function sectionId(depth: number, slug: string, parentIds: string[]): string {
  if (depth === 2) return chapterId(slug);
  const parent = parentIds[depth - 3] ?? "";
  if (depth === 3 && parent === "annexes") {
    const short = APPENDIX_IDS.find(([re]) => re.test(slug));
    if (short) return short[1];
  }
  return parent ? `${parent}-${slug}` : slug;
}

function lex(markdown: string): Token[] {
  return new Marked().lexer(markdown);
}

/** Splits the playbook into sections, one per ##, ### or #### heading. */
export function parsePlaybook(markdown: string): ParsedPlaybook {
  const tokens = lex(markdown);
  const sections: PlaybookSection[] = [];
  const used = new Set<string>();
  // parentIds[0] = current ## id, parentIds[1] = current ### id
  const parentIds: string[] = [];
  let title = "";
  let chapter = "";
  let current: PlaybookSection | null = null;
  let body: string[] = [];

  const flush = () => {
    if (current) sections.push({ ...current, body: body.join("").trim() });
    body = [];
  };

  for (const token of tokens) {
    if (token.type !== "heading") {
      body.push(token.raw);
      continue;
    }
    const { depth, text } = token as Tokens.Heading;
    if (depth === 1) {
      title = title || unescapeMd(text);
      continue;
    }
    if (depth > 4) {
      body.push(token.raw);
      continue;
    }
    flush();
    const clean = unescapeMd(text);
    let id = sectionId(depth, slugify(clean), parentIds);
    for (let n = 2; used.has(id); n++) id = `${id.replace(/-\d+$/, "")}-${n}`;
    used.add(id);
    parentIds.length = depth - 2;
    parentIds[depth - 2] = id;
    if (depth === 2) chapter = clean;
    current = { id, depth: depth as 2 | 3 | 4, title: clean, chapter: depth === 2 ? clean : chapter, body: "" };
  }
  flush();
  return { title, sections };
}

/** Resolves a (possibly truncated) in-document anchor to a real section id. */
export function resolveAnchor(target: string, ids: readonly string[]): string | null {
  return ids.find((id) => id === target) ?? ids.find((id) => id.startsWith(target)) ?? null;
}

/** Markdown → plain text, for search results and the MENTOR prompt. */
export function toPlainText(markdown: string): string {
  return markdown
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, "[image : $1]")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\*\*|__/g, "")
    .replace(/(^|\W)\*(\S[^*]*?)\*(?=\W|$)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type RenderOptions = {
  /** Base URL for images referenced by the markdown (e.g. "/playbook-files/"). */
  assetBase: string;
  /** Whether an image file shipped with the playbook. Missing ones become a caption. */
  hasAsset: (file: string) => boolean;
};

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function rewriteImages(html: string, opts: RenderOptions): string {
  return html.replace(/<img\b([^>]*)>/g, (tag, attrs: string) => {
    const src = attrs.match(/\bsrc="([^"]+)"/)?.[1] ?? "";
    const alt = attrs.match(/\balt="([^"]*)"/)?.[1] ?? "";
    const local = !/^[a-z]+:|^\//i.test(src) && !src.includes("..");
    if (!local) return tag;
    if (!opts.hasAsset(src)) return `<span class="playbook-missing-image">[Image : ${escapeAttr(alt)}]</span>`;
    return tag.replace(/\bsrc="[^"]+"/, `src="${opts.assetBase}${encodeURIComponent(src)}" loading="lazy"`);
  });
}

/**
 * Renders the playbook to HTML. Headings get the same ids as parsePlaybook, and
 * in-document links that point to a truncated anchor are resolved to the real one.
 * The markdown is trusted repo content (not user input), so raw HTML is kept.
 */
export function renderPlaybookHtml(markdown: string, opts: RenderOptions): string {
  const { sections } = parsePlaybook(markdown);
  const ids = sections.map((s) => s.id);
  let next = 0;
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        if (depth < 2 || depth > 4) return `<h${depth}>${inner}</h${depth}>\n`;
        const id = ids[next++];
        return `<h${depth} id="${escapeAttr(id)}">${inner}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        if (href.startsWith("#")) {
          const id = resolveAnchor(href.slice(1), ids) ?? href.slice(1);
          return `<a href="#${escapeAttr(id)}">${inner}</a>`;
        }
        const t = title ? ` title="${escapeAttr(title)}"` : "";
        return `<a href="${escapeAttr(href)}"${t} target="_blank" rel="noreferrer">${inner}</a>`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false });
  return rewriteImages(html, opts);
}
