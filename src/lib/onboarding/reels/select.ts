import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { runLunaStructured, withAnthropicFallback } from "@/lib/llm/fallback";
import type { Reel } from "./ig-reels";

// Picks which reels are worth seeding: the newest ones whose caption shows one
// of the salon's services. Lifestyle/promo/greeting reels are dropped instead
// of padding the feed — the Cloud Function would hold them out anyway.

const MODEL = "claude-haiku-5-5";
const CAPTION_CHARS = 400;

export type CaptionCandidate = { id: string; caption: string };
export type ReelClassifier = (candidates: CaptionCandidate[], services: string[]) => Promise<Set<string>>;

// Each kept reel must name the service it shows (by its number in the list):
// "sounds beauty-related" is not enough. Mirrors the publishable rule of the
// backend matcher (goglow-firebase instagram/serviceMatcherLLM.js), which
// otherwise hides the reel after upload and wastes one of the 5 slots.
export const MatchSchema = z.object({
  matches: z.array(z.object({ reelId: z.string(), serviceNumber: z.number() })),
});

const SYSTEM_PROMPT = [
  "Tu tries les reels Instagram d'un salon de beauté.",
  "Pour chaque reel, trouve le service de la liste numérotée que la vidéo montre réellement :",
  "le résultat, la technique ou l'avant/après d'une prestation précise et réservable.",
  "Garde un reel SEULEMENT si la légende nomme ou décrit clairement cette prestation",
  "et que le reel aurait sa place sur la page de ce service.",
  "Les hashtags font partie de la légende.",
  "Un avant/après ou une « transformation » compte quand la légende ou ses hashtags décrivent le travail réalisé",
  "(ex. « tout couper », « de brune à blonde », #CoupeHomme, #balayage) et que ce travail correspond à un service",
  "de la liste, même sous un autre nom (une coupe homme correspond à un service de coupe).",
  "Écarte : légendes vagues ou d'ambiance (« transformation », « élégance ») qui ne décrivent pas le travail réalisé,",
  "présentation d'outils, de matériel ou de produits, vœux, annonces, promos, ouverture d'agenda,",
  "lifestyle, conseils généraux, concours, recrutement, et toute prestation absente de la liste.",
  "Dans le doute, écarte. Réponds avec les reels gardés et le numéro du service.",
].join(" ");

async function matchWithHaiku(userContent: string) {
  const client = new Anthropic({ timeout: 60_000 });
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 4096, // Haiku 5.5 thinking counts toward the cap
    system: SYSTEM_PROMPT,
    output_config: { format: zodOutputFormat(MatchSchema), effort: "low" },
    messages: [{ role: "user", content: userContent }],
  });
  return response.parsed_output;
}

/** Default classifier: one Haiku call for all captions. */
export const haikuReelClassifier: ReelClassifier = async (candidates, services) => {
  const userContent = `Services du salon :\n${services.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nReels :\n${JSON.stringify(candidates)}`;
  const parsed = await withAnthropicFallback(
    () => matchWithHaiku(userContent),
    async () => {
      const { output } = await runLunaStructured({
        system: SYSTEM_PROMPT,
        user: userContent,
        schema: MatchSchema,
        name: "reel_matches",
        maxOutputTokens: 4096,
        timeoutMs: 60_000,
      });
      return output;
    },
    "reel selection",
  );
  const ids = new Set(candidates.map((c) => c.id));
  const validService = (n: number) => Number.isInteger(n) && n >= 1 && n <= services.length;
  return new Set(
    (parsed?.matches ?? [])
      .filter((m) => ids.has(m.reelId) && validService(m.serviceNumber))
      .map((m) => m.reelId),
  );
};

const newestFirst = (a: Reel, b: Reel) => (b.timestamp ?? "").localeCompare(a.timestamp ?? "");

/**
 * The `limit` newest reels whose caption matches a salon service. With no
 * service list to judge against (e.g. a dry-run without an account), falls
 * back to the newest reels.
 */
export async function selectServiceReels(
  reels: readonly Reel[],
  services: readonly string[],
  limit: number,
  classify: ReelClassifier = haikuReelClassifier,
): Promise<Reel[]> {
  const sorted = [...reels].sort(newestFirst);
  const serviceNames = services.map((s) => s.trim()).filter(Boolean);
  if (serviceNames.length === 0) return sorted.slice(0, limit);

  const candidates = sorted
    .filter((r) => r.caption.trim())
    .map((r) => ({ id: r.instagramVideoId, caption: r.caption.trim().slice(0, CAPTION_CHARS) }));
  if (candidates.length === 0) return [];

  const keep = await classify(candidates, serviceNames);
  return sorted.filter((r) => keep.has(r.instagramVideoId)).slice(0, limit);
}
