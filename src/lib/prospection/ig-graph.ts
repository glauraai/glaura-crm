import type { IgProfile } from "@/lib/prospection/ig-match";

// Instagram Business Discovery provider (Graph API).
// Looks up a PUBLIC Business/Creator account by username from our own IG
// business account (@glaura.app). Official, no personal cookies, runs from
// any IP (VPS included). Returns the same IgProfile shape the cross-validation
// scorer consumes — the `website` field maps to bioLinks (the salon's booking
// link in bio = our strongest signal).
//
// Auth: a Page access token with instagram_basic + instagram_manage_insights
// (env IG_GRAPH_TOKEN) + our IG business user id (env IG_GRAPH_USER_ID).

const GRAPH_VERSION = process.env.IG_GRAPH_VERSION ?? "v25.0";

export class IgGraphAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IgGraphAuthError";
  }
}

export class IgGraphRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IgGraphRateLimitError";
  }
}

// Graph error codes that mean "stop the run" rather than "this handle is bad".
const AUTH_CODES = new Set([190, 102, 10, 200, 803]);
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

type GraphError = { message: string; code?: number; error_subcode?: number };

// ---------------------------------------------------------------------------
// Quota guard. Every Graph response reports how much of the app's rolling
// hourly budget is used (X-App-Usage, and X-Business-Use-Case-Usage for
// business-scoped tokens), as percentages. The whole Meta app shares that
// budget — prospect enrichment, onboarding reels, the IG inbox — so batch
// jobs stop well before 100% (code 4) to leave room for the interactive ones.
// ---------------------------------------------------------------------------

const DEFAULT_QUOTA_GUARD_PCT = 60;

const usageFields = (entry: unknown): number[] => {
  if (!entry || typeof entry !== "object") return [];
  const e = entry as Record<string, unknown>;
  return [e.call_count, e.total_cputime, e.total_time].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
};

const parseJsonHeader = (value: string | null): unknown => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Highest usage percentage Meta reports in a Graph response's headers, or null when absent. */
export function parseGraphUsagePct(headers: Headers): number | null {
  const appUsage = usageFields(parseJsonHeader(headers.get("x-app-usage")));
  const buc = parseJsonHeader(headers.get("x-business-use-case-usage"));
  const bucUsage = buc && typeof buc === "object"
    ? Object.values(buc as Record<string, unknown>).flatMap((list) => (Array.isArray(list) ? list.flatMap(usageFields) : []))
    : [];
  const all = [...appUsage, ...bucUsage];
  return all.length > 0 ? Math.max(...all) : null;
}

// Last usage Meta reported to this process. Module state on purpose: the
// enrichment loop reads it between prospects without threading it through
// every lookup's return type.
let lastUsagePct: number | null = null;

/** Usage percentage from the latest Business Discovery response, or null if none reported yet. */
export function igGraphUsagePct(): number | null {
  return lastUsagePct;
}

function recordUsage(headers: Headers): void {
  const pct = parseGraphUsagePct(headers);
  if (pct != null) lastUsagePct = pct;
}

/** Stop threshold for batch jobs (env PROSPECT_IG_MAX_USAGE_PCT): 1–99, default 60. */
export function quotaGuardThresholdPct(raw: string | undefined): number {
  const value = Number(raw);
  return raw && Number.isFinite(value) && value >= 1 && value <= 99 ? value : DEFAULT_QUOTA_GUARD_PCT;
}

export type IgGraphConfig = { token: string; userId: string };

export function igGraphConfig(): IgGraphConfig | null {
  const token = process.env.IG_GRAPH_TOKEN;
  const userId = process.env.IG_GRAPH_USER_ID;
  return token && userId ? { token, userId } : null;
}

const FIELDS = "username,name,followers_count,media_count,biography,website";
const RICH_FIELDS = "username,name,followers_count,media_count,biography,website,media.limit(12){media_type,timestamp,caption}";

export type IgRichProfile = IgProfile & {
  mediaCount: number | null;
  recentMedia: Array<{ media_type?: string; timestamp?: string; caption?: string }>;
};

// Look up one handle with recent media (for GTM 1 bis video cadence & bio friction scoring).
export async function businessDiscoveryWithMedia(
  handle: string,
  config: IgGraphConfig,
): Promise<IgRichProfile | null> {
  const fields = `business_discovery.username(${handle}){${RICH_FIELDS}}`;
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${config.userId}?fields=${encodeURIComponent(fields)}&access_token=${config.token}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  recordUsage(response.headers);
  const body = (await response.json()) as {
    business_discovery?: {
      username?: string;
      name?: string;
      followers_count?: number;
      media_count?: number;
      biography?: string;
      website?: string;
      media?: { data?: Array<{ media_type?: string; timestamp?: string; caption?: string }> };
    };
    error?: GraphError;
  };

  if (body.error) {
    const { code, message } = body.error;
    if (code != null && AUTH_CODES.has(code)) throw new IgGraphAuthError(`Graph API: ${message} (code ${code})`);
    if (code != null && RATE_LIMIT_CODES.has(code)) throw new IgGraphRateLimitError(`Graph API rate-limit (code ${code})`);
    return null;
  }

  const bd = body.business_discovery;
  if (!bd?.username) return null;

  return {
    username: bd.username,
    fullName: bd.name ?? null,
    followers: typeof bd.followers_count === "number" ? bd.followers_count : null,
    mediaCount: typeof bd.media_count === "number" ? bd.media_count : null,
    biography: bd.biography ?? null,
    bioLinks: bd.website ? [bd.website] : [],
    categoryName: null,
    isPrivate: false,
    businessAddress: null,
    recentMedia: Array.isArray(bd.media?.data) ? bd.media.data : [],
  };
}

// Look up one handle. Returns null when the account doesn't exist or isn't a
// Business/Creator account (both are "not found" for our purposes).
export async function businessDiscovery(handle: string, config: IgGraphConfig): Promise<IgProfile | null> {
  const fields = `business_discovery.username(${handle}){${FIELDS}}`;
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${config.userId}?fields=${encodeURIComponent(fields)}&access_token=${config.token}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  recordUsage(response.headers);
  const body = (await response.json()) as {
    business_discovery?: {
      username?: string;
      name?: string;
      followers_count?: number;
      media_count?: number;
      biography?: string;
      website?: string;
    };
    error?: GraphError;
  };

  if (body.error) {
    const { code, message } = body.error;
    if (code != null && AUTH_CODES.has(code)) throw new IgGraphAuthError(`Graph API: ${message} (code ${code})`);
    if (code != null && RATE_LIMIT_CODES.has(code)) throw new IgGraphRateLimitError(`Graph API rate-limit (code ${code})`);
    // code 110 / subcode 2207013 = "Invalid user id" (unknown handle or not a
    // business account) — a normal miss, not an error.
    return null;
  }

  const bd = body.business_discovery;
  if (!bd?.username) return null;

  return {
    username: bd.username,
    fullName: bd.name ?? null,
    followers: typeof bd.followers_count === "number" ? bd.followers_count : null,
    biography: bd.biography ?? null,
    bioLinks: bd.website ? [bd.website] : [],
    categoryName: null, // not exposed by business_discovery
    isPrivate: false, // discovery only returns public business accounts
    businessAddress: null, // not exposed; location comes from biography
  };
}
