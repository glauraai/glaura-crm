import type { FeatureStatus, ProductModule } from "./types";

// Instant keyword search over the product playbook. Runs in the browser while
// the rep types, and on the server as the fallback when the AI is unavailable.

export type ProductSearchHit = {
  key: string;
  kind: "feature" | "question";
  moduleId: string;
  moduleTitle: string;
  title: string;
  snippet: string;
  status: FeatureStatus | null;
  score: number;
};

const STOPWORDS = new Set(
  "le la les l de des du d un une et ou est sont pour par avec sans sur dans en a au aux que qui quoi quel quelle quels quelles comment combien ce cet cette ces c on peut peux il elle ils elles je tu vous nous se sa son ses mon ma mes ton ta tes votre vos leur y ne pas plus est-ce ça ca faire fait si oui non".split(" "),
);

const SYNONYMS: Record<string, string> = {
  insta: "instagram",
  ig: "instagram",
  wa: "whatsapp",
  whats: "whatsapp",
  dm: "messages",
  sms: "sms",
  rdv: "rendez-vous",
  prix: "tarif",
  tarifs: "tarif",
  caisse: "caisse",
  tpe: "terminal",
  stock: "stock",
  produit: "produits",
  boutique: "boutique",
  fidelisation: "fidelite",
  automatisation: "flows",
  automatisations: "flows",
  scenario: "flows",
  relances: "relance",
  avis: "avis",
  ia: "laura",
  telephone: "telephone",
  appels: "telephone",
  appel: "telephone",
};

export function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function queryTokens(query: string): string[] {
  const raw = normalize(query).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  return [...new Set(raw.map((t) => SYNONYMS[t] ?? t))];
}

function scoreText(tokens: readonly string[], fields: readonly { text: string; weight: number }[]): number {
  const haystacks = fields.map((f) => ({ text: normalize(f.text), weight: f.weight }));
  return tokens.reduce((total, token) => {
    const best = Math.max(0, ...haystacks.filter((h) => h.text.includes(token)).map((h) => h.weight));
    return total + best;
  }, 0);
}

export function searchProductPlaybook(query: string, modules: readonly ProductModule[], limit = 6): ProductSearchHit[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];

  const hits: ProductSearchHit[] = modules.flatMap((m) => {
    const features = m.features.map((f) => ({
      key: `f:${f.id}`,
      kind: "feature" as const,
      moduleId: m.id,
      moduleTitle: m.title,
      title: f.name,
      snippet: f.caveat ? `${f.what} ⚠ ${f.caveat}` : f.what,
      status: f.status,
      score: scoreText(tokens, [
        { text: f.name, weight: 3 },
        { text: m.title, weight: 1 },
        { text: `${f.what} ${f.benefit} ${f.caveat ?? ""} ${f.where}`, weight: 1 },
      ]),
    }));
    const questions = m.objections.map((o, i) => ({
      key: `q:${m.id}:${i}`,
      kind: "question" as const,
      moduleId: m.id,
      moduleTitle: m.title,
      title: `« ${o.q} »`,
      snippet: o.a,
      status: null,
      score: scoreText(tokens, [
        { text: o.q, weight: 2 },
        { text: o.a, weight: 1 },
      ]),
    }));
    return [...features, ...questions];
  });

  return hits
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}

const STATUS_TEXT: Record<FeatureStatus, string> = {
  LIVE: "Disponible",
  BETA: "Pilote — à confirmer avec l'équipe",
  SOON: "Pas encore disponible — ne pas vendre",
};

/** Plain-text answer used when the AI is unavailable. */
export function formatSearchFallback(hits: readonly ProductSearchHit[]): string {
  if (hits.length === 0) {
    return "Je n'ai rien trouvé dans le playbook produit. Reformule avec le nom de la fonctionnalité (ex. Shopify, WhatsApp, caisse, flows).";
  }
  return hits
    .slice(0, 3)
    .map((h) => `• ${h.title}${h.status ? ` (${STATUS_TEXT[h.status]})` : ""} — ${h.moduleTitle}\n  ${h.snippet}`)
    .join("\n");
}
