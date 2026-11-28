import { z } from "zod";
import type { AcquisitionChannel } from "@/generated/prisma/enums";

/**
 * Shared optional acquisition/attribution fields accepted by all inbound CRM
 * endpoints (`/api/leads/laura`, `/api/self-serve/signup-started`,
 * `/api/self-serve/onboard`). All fields are optional so legacy callers keep
 * working without change.
 */
const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const attributionFieldShape = {
  utmSource: optionalTrimmed(255),
  utmMedium: optionalTrimmed(255),
  utmCampaign: optionalTrimmed(255),
  fbclid: optionalTrimmed(500),
  gclid: optionalTrimmed(500),
  ttclid: optionalTrimmed(500),
  referrer: optionalTrimmed(1000),
  /** True when the client actively inspected the landing URL/referrer so a
   *  visit with zero ad click IDs and zero UTMs can be classified as ORGANIC
   *  (direct) instead of unknown/unmeasured (`null`). */
  attributionTracked: z.boolean().optional(),
};

export const attributionInputSchema = z.object(attributionFieldShape);

export type AttributionInput = {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  ttclid?: string | null;
  referrer?: string | null;
  attributionTracked?: boolean;
};

export type PersistedAttribution = {
  acquisitionChannel: AcquisitionChannel | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  adClickId: string | null;
  referrer: string | null;
};

const PAID_MEDIUMS = new Set([
  "cpc",
  "ppc",
  "paid",
  "paid_social",
  "paidsocial",
  "paid-social",
  "paid_search",
  "paidsearch",
  "paid-search",
  "ads",
  "ad",
  "display",
  "cpm",
  "cpv",
  "sem",
  "retargeting",
  "remarketing",
  "sponsored",
  "shopping",
  "video_ads",
  "social_ads",
]);

const PAID_SOURCES = new Set([
  "google_ads",
  "googleads",
  "google-ads",
  "adwords",
  "meta_ads",
  "metaads",
  "meta-ads",
  "fb_ads",
  "fbads",
  "facebook_ads",
  "ig_ads",
  "instagram_ads",
  "tiktok_ads",
  "tiktokads",
  "bing_ads",
  "ads",
]);

function clean(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

/**
 * Strips query strings and fragments from a referrer URL before storing so
 * tokens/emails in third-party URLs are never persisted.
 */
export function sanitizeReferrer(raw: string | null | undefined): string | null {
  const value = clean(raw, 1000);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase();
    // Ignore internal Glaura hops (pro.glaura.ai / glaura.ai) as external referrers.
    if (host === "glaura.ai" || host.endsWith(".glaura.ai")) return null;
    return `${url.origin}${url.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

export function buildAdClickId(input: Pick<AttributionInput, "fbclid" | "gclid" | "ttclid">): string | null {
  const fbclid = clean(input.fbclid, 500);
  if (fbclid) return `fbclid:${fbclid}`;
  const gclid = clean(input.gclid, 500);
  if (gclid) return `gclid:${gclid}`;
  const ttclid = clean(input.ttclid, 500);
  if (ttclid) return `ttclid:${ttclid}`;
  return null;
}

/**
 * Classifies an inbound website lead as `ADS`, `ORGANIC`, or `null` (unmeasured).
 * - Click IDs (`fbclid`/`gclid`/`ttclid`) or paid `utm_medium` / `utm_source` -> `ADS`
 * - Non-paid `utm_*`, external `referrer`, or explicit `attributionTracked: true` -> `ORGANIC`
 * - No tracking signals at all -> `null` (avoids mislabeling untracked legacy leads)
 */
export function classifyAcquisition(input: AttributionInput): PersistedAttribution {
  const utmSource = clean(input.utmSource, 255);
  const utmMedium = clean(input.utmMedium, 255);
  const utmCampaign = clean(input.utmCampaign, 255);
  const adClickId = buildAdClickId(input);
  const referrer = sanitizeReferrer(input.referrer);

  const srcLower = utmSource?.toLowerCase() ?? "";
  const medLower = utmMedium?.toLowerCase() ?? "";

  const isPaid =
    Boolean(adClickId) ||
    PAID_MEDIUMS.has(medLower) ||
    PAID_SOURCES.has(srcLower) ||
    medLower.startsWith("paid");

  if (isPaid) {
    return {
      acquisitionChannel: "ADS",
      utmSource,
      utmMedium,
      utmCampaign,
      adClickId,
      referrer,
    };
  }

  const hasOrganicSignal = Boolean(utmSource || utmMedium || utmCampaign || referrer || input.attributionTracked);
  return {
    acquisitionChannel: hasOrganicSignal ? "ORGANIC" : null,
    utmSource,
    utmMedium,
    utmCampaign,
    adClickId: null,
    referrer,
  };
}

/**
 * First-touch merge helper when updating an existing Salon row (e.g. signup-started
 * followed by onboard, or double submit). Never overwrites existing attribution;
 * only fills missing fields or upgrades an unmeasured (`null`) row, or upgrades
 * `ORGANIC` -> `ADS` if a concrete ad click ID arrives.
 */
export function mergeFirstTouchAttribution(
  existing: Partial<PersistedAttribution> | null | undefined,
  incoming: PersistedAttribution,
): Partial<PersistedAttribution> {
  if (!existing) {
    return incoming.acquisitionChannel || incoming.utmSource || incoming.utmMedium || incoming.utmCampaign || incoming.adClickId || incoming.referrer
      ? incoming
      : {};
  }

  const patch: Partial<PersistedAttribution> = {};

  if (!existing.acquisitionChannel && incoming.acquisitionChannel) {
    patch.acquisitionChannel = incoming.acquisitionChannel;
  } else if (existing.acquisitionChannel === "ORGANIC" && incoming.acquisitionChannel === "ADS" && incoming.adClickId) {
    patch.acquisitionChannel = "ADS";
  }
  if (!existing.utmSource && incoming.utmSource) patch.utmSource = incoming.utmSource;
  if (!existing.utmMedium && incoming.utmMedium) patch.utmMedium = incoming.utmMedium;
  if (!existing.utmCampaign && incoming.utmCampaign) patch.utmCampaign = incoming.utmCampaign;
  if (!existing.adClickId && incoming.adClickId) patch.adClickId = incoming.adClickId;
  if (!existing.referrer && incoming.referrer) patch.referrer = incoming.referrer;

  return patch;
}

export type AcquisitionBadge = {
  channel: AcquisitionChannel;
  label: string;
  detail: string | null;
};

function referrerHost(referrer: string | null | undefined): string {
  if (!referrer) return "";
  try {
    return new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * Formats a concise French badge (`Ads · Meta`, `Ads · Google`, `Organique · SEO`,
 * `Organique · IA (ChatGPT)`, etc.) for the `/salons` list and salon detail page.
 */
export function acquisitionBadge(salon: {
  acquisitionChannel?: AcquisitionChannel | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  adClickId?: string | null;
  referrer?: string | null;
}): AcquisitionBadge | null {
  if (!salon.acquisitionChannel) return null;

  const src = (salon.utmSource ?? "").toLowerCase();
  const click = (salon.adClickId ?? "").toLowerCase();
  const host = referrerHost(salon.referrer);

  if (salon.acquisitionChannel === "ADS") {
    let platform: string | null = null;
    if (click.startsWith("fbclid:") || /^(fb|facebook|ig|instagram|meta|fb_ads|ig_ads|meta_ads|meta-ads|facebook_ads|instagram_ads)$/.test(src)) {
      platform = "Meta";
    } else if (click.startsWith("gclid:") || /^(google|google_ads|googleads|google-ads|adwords)$/.test(src)) {
      platform = "Google";
    } else if (click.startsWith("ttclid:") || /^(tiktok|tik_tok|tiktok_ads|tiktokads)$/.test(src)) {
      platform = "TikTok";
    } else if (salon.utmSource) {
      platform = salon.utmSource;
    }

    const detail = [salon.utmCampaign, !platform ? salon.utmMedium : null].filter(Boolean).join(" · ") || null;
    return {
      channel: "ADS",
      label: platform ? `Ads · ${platform}` : "Ads",
      detail,
    };
  }

  // ORGANIC
  let sub: string | null = null;
  if (src.includes("chatgpt") || host.includes("chatgpt.com") || host.includes("openai.com")) {
    sub = "IA (ChatGPT)";
  } else if (src.includes("perplexity") || host.includes("perplexity.ai") || src.includes("claude") || host.includes("claude.ai")) {
    sub = "IA";
  } else if (src === "seo" || host.includes("google.") || host.includes("bing.") || host.includes("ecosia.") || host.includes("qwant.") || host.includes("duckduckgo.")) {
    sub = "SEO";
  } else if (src === "blog") {
    sub = "Blog";
  } else if (
    src.includes("instagram") || src === "ig" || host.includes("instagram.com") ||
    src.includes("facebook") || src === "fb" || host.includes("facebook.com") ||
    src.includes("tiktok") || host.includes("tiktok.com") ||
    src.includes("linkedin") || host.includes("linkedin.com") ||
    src.includes("youtube") || host.includes("youtube.com")
  ) {
    sub = "Social";
  } else if (!src && !host && !salon.utmMedium && !salon.utmCampaign) {
    sub = "Direct";
  } else if (salon.utmSource) {
    sub = salon.utmSource;
  } else if (host) {
    sub = host;
  }

  const detail = [salon.utmCampaign, salon.utmMedium].filter(Boolean).join(" · ") || null;
  return {
    channel: "ORGANIC",
    label: sub ? `Organique · ${sub}` : "Organique",
    detail,
  };
}

/**
 * Extracts `UTM : source / medium / campaign` written by `/api/leads/laura`
 * into `Salon.notes` so historical leads can be backfilled into structured columns.
 */
export function parseUtmFromNotes(notes: string | null | undefined): AttributionInput | null {
  if (!notes) return null;
  const match = notes.match(/^UTM\s*:\s*(.+)$/m);
  if (!match) return null;
  const parts = match[1]
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return {
    utmSource: parts[0] ?? null,
    utmMedium: parts[1] ?? null,
    utmCampaign: parts[2] ?? null,
  };
}
