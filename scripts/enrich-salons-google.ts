// Fetches each warm salon's Google Business Profile (rating, review count, status)
// and stores it in Salon.gtmScoreBreakdown so the fit score can use it. Most warm
// salons have no linked Prospect, so they had no Google data at all.
//
// Usage: tsx scripts/enrich-salons-google.ts [--apply] [--all-open] [--refresh-days N]
//   default is a dry run; --all-open targets every open salon instead of warm ones.
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
import { isPlausibleMatch, placesApiKey } from "@/lib/prospection/google-places";
import { warmSalonWhere, CLOSED_SALON_STATUSES } from "@/lib/focus/warm";

const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = "places.id,places.displayName,places.rating,places.userRatingCount,places.businessStatus";
const DELAY_MS = 200;
const DEFAULT_REFRESH_DAYS = 30;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Lookup =
  | { status: "ok"; placeId: string; rating: number | null; reviews: number; business: string | null }
  | { status: "none" | "mismatch" | "error" };

async function lookup(key: string, name: string, where: string | null): Promise<Lookup> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELD_MASK },
    body: JSON.stringify({
      textQuery: [name, where, "France"].filter(Boolean).join(", "),
      languageCode: "fr",
      regionCode: "FR",
      maxResultCount: 1,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    throw new Error(`Places HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  if (!res.ok) return { status: "error" };
  const body = (await res.json()) as {
    places?: Array<{ id?: string; displayName?: { text?: string }; rating?: number; userRatingCount?: number; businessStatus?: string }>;
  };
  const p = body.places?.[0];
  if (!p?.id || !p.displayName?.text) return { status: "none" };
  if (!isPlausibleMatch(name, p.displayName.text)) return { status: "mismatch" };
  return { status: "ok", placeId: p.id, rating: p.rating ?? null, reviews: p.userRatingCount ?? 0, business: p.businessStatus ?? null };
}

function parseArgs(argv: string[]) {
  const i = argv.indexOf("--refresh-days");
  const refreshDays = i >= 0 ? Number(argv[i + 1]) : DEFAULT_REFRESH_DAYS;
  if (!Number.isFinite(refreshDays) || refreshDays < 0) throw new Error("--refresh-days must be a number >= 0");
  return { apply: argv.includes("--apply"), allOpen: argv.includes("--all-open"), refreshDays };
}

async function main() {
  const { apply, allOpen, refreshDays } = parseArgs(process.argv.slice(2));
  const key = placesApiKey();
  if (!key) throw new Error("GOOGLE_PLACES_KEY missing");
  const prisma = new PrismaClient();
  try {
    const where: Prisma.SalonWhereInput = allOpen
      ? { archivedAt: null, status: { notIn: [...CLOSED_SALON_STATUSES] } }
      : warmSalonWhere();
    const salons = await prisma.salon.findMany({
      where,
      select: { id: true, name: true, address: true, arrondissement: true, rating: true, gtmScoreBreakdown: true },
    });
    const cutoff = Date.now() - refreshDays * 86_400_000;
    const counts = { total: salons.length, skippedRecent: 0, ok: 0, none: 0, mismatch: 0, error: 0, closed: 0 };
    const reviewBands = { under50: 0, from50to149: 0, over150: 0 };

    for (const s of salons) {
      const bd = (s.gtmScoreBreakdown ?? {}) as Record<string, unknown>;
      const enrichedAt = typeof bd.googleEnrichedAt === "string" ? Date.parse(bd.googleEnrichedAt) : NaN;
      if (Number.isFinite(enrichedAt) && enrichedAt > cutoff) {
        counts.skippedRecent++;
        continue;
      }
      const where = s.address ?? (s.arrondissement ? `${s.arrondissement} Paris` : null);
      const r = await lookup(key, s.name, where);
      counts[r.status]++;
      const nowIso = new Date().toISOString();
      if (r.status === "ok") {
        if (r.business && r.business !== "OPERATIONAL") counts.closed++;
        if (r.reviews < 50) reviewBands.under50++;
        else if (r.reviews < 150) reviewBands.from50to149++;
        else reviewBands.over150++;
      }
      if (apply) {
        const google =
          r.status === "ok"
            ? { googlePlaceId: r.placeId, googleRating: r.rating, googleReviewCount: r.reviews, googleBusinessStatus: r.business }
            : {};
        await prisma.salon.update({
          where: { id: s.id },
          data: {
            gtmScoreBreakdown: { ...bd, ...google, googleMatch: r.status, googleEnrichedAt: nowIso } as Prisma.InputJsonValue,
            ...(r.status === "ok" && s.rating == null && r.rating != null ? { rating: r.rating } : {}),
          },
        });
      }
      await sleep(DELAY_MS);
    }
    console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", scope: allOpen ? "all-open" : "warm", counts, reviewBands }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
