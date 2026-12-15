import "server-only";
import { unstable_cache, updateTag } from "next/cache";
import { parisDay } from "./reports/dates";

// Single home of the admin caching policy (tags, TTLs, helpers).
//
// Mechanism: `unstable_cache`. `use cache` needs the app-wide `cacheComponents` flag, which would change
// caching semantics for the whole CRM; `unstable_cache` is still supported without it and gives per-function
// TTL + tags. Entries live in the in-process cache of the single `next start` container (lost on restart).
// Cached values must be JSON-serialisable (no Timestamp / Date / Map).

export const TAGS = {
  counts: "admin:counts",
  providers: "admin:providers",
  users: "admin:users",
  services: "admin:services",
  videos: "admin:videos",
  queries: "admin:queries",
  commission: "admin:commission",
  subscriptions: "admin:subscriptions",
  /** Every per-day bookings entry. */
  bookings: "admin:bookings",
  /** Only the entries of the current Paris day (cleared by the Rapports refresh button). */
  bookingsToday: "admin:bookings:today",
  /** Gateway reports (provider metrics, salons per day, activation) and the dashboard KPIs. */
  reports: "admin:reports",
} as const;
export type AdminTag = (typeof TAGS)[keyof typeof TAGS];

const HOUR = 3600;
const DAY = 24 * HOUR;
export const TTL = {
  /** Booking day / gateway report range that is entirely in the past. */
  bookingsPastDay: 30 * DAY,
  reportsPast: 7 * DAY,
  /** Anything that includes today (Paris). */
  live: HOUR,
  counts: 6 * HOUR,
  providers: 6 * HOUR,
  users: HOUR,
  services: DAY,
  content: 6 * HOUR,
  commission: DAY,
  subscriptions: 6 * HOUR,
} as const;

export type CacheOpts = { ttl: number; tags: readonly string[] };
export type Stamped<T> = { data: T; fetchedAt: number };
export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };
export type CachedLoaded<T> = { ok: true; data: T; fetchedAt: number } | { ok: false; error: string };

// ---- TTL selection (Europe/Paris) ----

/** `past` = the day is over (Paris), `live` = today. The class is part of the cache key so a day cached while live is never served as final. */
export const dayClass = (day: string, now: Date = new Date()): "past" | "live" => (day < parisDay(now) ? "past" : "live");

export const bookingDayPolicy = (day: string, now: Date = new Date()): CacheOpts & { cls: "past" | "live" } => {
  const cls = dayClass(day, now);
  return cls === "past"
    ? { cls, ttl: TTL.bookingsPastDay, tags: [TAGS.bookings] }
    : { cls, ttl: TTL.live, tags: [TAGS.bookings, TAGS.bookingsToday] };
};

/** Gateway report keyed by its range: ends before today -> 7 days, includes today -> 1 hour. */
export const reportPolicy = (rangeEnd: string | null, now: Date = new Date()): CacheOpts & { cls: "past" | "live" } => {
  const cls = rangeEnd !== null && dayClass(rangeEnd, now) === "past" ? "past" : "live";
  return { cls, ttl: cls === "past" ? TTL.reportsPast : TTL.live, tags: [TAGS.reports] };
};

// ---- Cache helpers ----

class LoadFailure extends Error {}

/** Caches `run()`. Throwing inside the cached function means failures are never stored; they propagate to the caller. */
export async function cached<T>(run: () => Promise<T>, keyParts: readonly string[], opts: CacheOpts): Promise<Stamped<T>> {
  const wrapped = unstable_cache(async () => ({ data: await run(), fetchedAt: Date.now() }), ["admin", ...keyParts], { revalidate: opts.ttl, tags: [...opts.tags] });
  return wrapped();
}

/** Same for loaders that return `{ok:false}` instead of throwing: failures are not stored and come back as `{ok:false}`. */
export async function cachedLoaded<T>(run: () => Promise<Loaded<T>>, keyParts: readonly string[], opts: CacheOpts): Promise<CachedLoaded<T>> {
  try {
    const { data, fetchedAt } = await cached(async () => {
      const r = await run();
      if (!r.ok) throw new LoadFailure(r.error);
      return r.data;
    }, keyParts, opts);
    return { ok: true, data, fetchedAt };
  } catch (err) {
    if (err instanceof LoadFailure) return { ok: false, error: err.message };
    throw err;
  }
}

/** Expires the tagged entries so the next read is fresh. Server actions only; never throws (a cache problem must not fail a mutation). */
export function invalidateAdmin(tags: readonly string[]): void {
  for (const tag of new Set(tags)) {
    try {
      updateTag(tag);
    } catch (err) {
      console.error("[admin-cache] invalidation impossible", tag, err);
    }
  }
}

/** "il y a 3 min" style label for a `fetchedAt` stamp. */
export function freshnessLabel(fetchedAt: number | null | undefined, now: number = Date.now()): string | null {
  if (!fetchedAt) return null;
  const min = Math.max(0, Math.floor((now - fetchedAt) / 60_000));
  if (min < 1) return "Données mises à jour à l’instant";
  if (min < 60) return `Données mises à jour il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `Données mises à jour il y a ${h} h` : `Données mises à jour il y a ${Math.floor(h / 24)} j`;
}
