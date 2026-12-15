// Keyword search shared by the sales and product playbooks. Pure and
// browser-safe: runs while the rep types, and on the server as the AI fallback.

export type SearchStatus = "LIVE" | "BETA" | "SOON";

export type SearchDoc = {
  key: string;
  /** Short label shown on the result, e.g. "Objection", "Script", "Fonctionnalité". */
  kind: string;
  title: string;
  /** Full text shown when the result is opened (answer, script, checklist…). */
  body: string;
  /** Chapter / module name. */
  section: string;
  /** Anchor to jump to, when the page has one. */
  href?: string;
  status?: SearchStatus;
};

export type SearchHit = SearchDoc & { score: number };

const STOPWORDS = new Set(
  "le la les l de des du d un une et ou est sont pour par avec sans sur dans en a au aux que qui quoi quel quelle quels quelles comment combien ce cet cette ces c on peut peux il elle ils elles je j tu vous nous se sa son ses mon ma mes ton ta tes votre vos leur y ne n pas plus est-ce ça ca faire fait si oui non dire dit".split(" "),
);

const SYNONYMS: Record<string, string> = {
  insta: "instagram",
  ig: "instagram",
  wa: "whatsapp",
  whats: "whatsapp",
  dm: "messages",
  rdv: "rendez-vous",
  prix: "tarif",
  tarifs: "tarif",
  cher: "tarif",
  coute: "tarif",
  tpe: "terminal",
  produit: "produits",
  fidelisation: "fidelite",
  automatisation: "flows",
  automatisations: "flows",
  relances: "relance",
  ia: "laura",
  appels: "telephone",
  appel: "telephone",
  objections: "objection",
  scripts: "script",
  closer: "closing",
  signer: "closing",
  signature: "closing",
};

export function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function queryTokens(query: string): string[] {
  const raw = normalize(query).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  return [...new Set(raw.map((t) => SYNONYMS[t] ?? t))];
}

function scoreDoc(tokens: readonly string[], doc: SearchDoc): number {
  const fields = [
    { text: normalize(doc.title), weight: 3 },
    { text: normalize(`${doc.section} ${doc.kind}`), weight: 1 },
    { text: normalize(doc.body), weight: 1 },
  ];
  return tokens.reduce((total, token) => total + Math.max(0, ...fields.filter((f) => f.text.includes(token)).map((f) => f.weight)), 0);
}

export function searchDocs(query: string, docs: readonly SearchDoc[], limit = 6): SearchHit[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];
  return docs
    .map((doc) => ({ ...doc, score: scoreDoc(tokens, doc) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}

const STATUS_TEXT: Record<SearchStatus, string> = {
  LIVE: "Disponible",
  BETA: "Pilote — à confirmer avec l'équipe",
  SOON: "Pas encore disponible — ne pas vendre",
};

/** Plain-text answer used when the AI is unavailable. */
export function formatSearchFallback(hits: readonly SearchHit[]): string {
  if (hits.length === 0) {
    return "Je n'ai rien trouvé dans le playbook. Reformule avec un mot-clé (ex. Planity, prix, Shopify, WhatsApp, closing).";
  }
  return hits
    .slice(0, 3)
    .map((h) => `• ${h.title}${h.status ? ` (${STATUS_TEXT[h.status]})` : ""} — ${h.section}\n  ${h.body}`)
    .join("\n");
}
