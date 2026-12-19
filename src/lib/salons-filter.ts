import type { Prisma } from "@/generated/prisma/client";
import { isFitPriority } from "@/lib/gtm/fit-priority";

export type SalonOriginKey =
  | "website"
  | "website_pro"
  | "website_laura"
  | "website_callback"
  | "instagram"
  | "scrape"
  | "import"
  | "airtable";

export const ORIGIN_LABELS: Record<SalonOriginKey, string> = {
  website: "Site web (/pro, /laura, rappel)",
  website_pro: "Site web · /pro",
  website_laura: "Site web · /laura",
  website_callback: "Site web · Demande de rappel",
  instagram: "Instagram DM",
  scrape: "Prospection",
  import: "Import CSV",
  airtable: "Airtable",
};

export const WEBSITE_ORIGIN_KEYS: readonly SalonOriginKey[] = [
  "website",
  "website_pro",
  "website_laura",
  "website_callback",
];

export function isWebsiteOrigin(origin: string | undefined): boolean {
  return Boolean(origin && (WEBSITE_ORIGIN_KEYS as readonly string[]).includes(origin));
}

/**
 * Builds a Prisma SalonWhereInput for the Provenance / Origin filter.
 * Captures every website inbound path:
 * - /pro self-serve signups & previews (`self_serve:*`, `self_serve_email:*`, `Page /pro/creer-ma-page`, `Page /compte-en-24h`)
 * - /laura & Laura essai demos (`laura_essai`, `Page /laura`, `laura_lead:*`, `laura_lead_phone:*`)
 * - "Être rappelé" callback forms (`Rappel *`, `Page /laura`, `laura_lead*`, `priorityLabel` "Lead entrant")
 */
export function buildOriginWhere(origin: string | undefined): Prisma.SalonWhereInput | null {
  switch (origin) {
    case "website":
      return {
        OR: [
          { externalRef: { startsWith: "self_serve:" } },
          { externalRef: { startsWith: "self_serve_email:" } },
          { externalRef: { startsWith: "laura_lead:" } },
          { externalRef: { startsWith: "laura_lead_phone:" } },
          { sourceLabel: { startsWith: "Page /" } },
          { sourceLabel: { startsWith: "Rappel " } },
          { sourceLabel: "laura_essai" },
          { priorityLabel: { contains: "Lead entrant", mode: "insensitive" } },
        ],
      };
    case "website_pro":
      return {
        AND: [
          {
            OR: [
              { externalRef: { startsWith: "self_serve:" } },
              { externalRef: { startsWith: "self_serve_email:" } },
              { sourceLabel: "Page /pro/creer-ma-page" },
              { sourceLabel: "Page /compte-en-24h" },
              { sourceLabel: { startsWith: "Rappel /pro" } },
            ],
          },
          { NOT: { sourceLabel: "laura_essai" } },
        ],
      };
    case "website_laura":
      return {
        OR: [
          { sourceLabel: "laura_essai" },
          { sourceLabel: "Page /laura" },
          { externalRef: { startsWith: "laura_lead:" } },
          { externalRef: { startsWith: "laura_lead_phone:" } },
        ],
      };
    case "website_callback":
      return {
        OR: [
          { sourceLabel: { startsWith: "Rappel " } },
          { sourceLabel: "Page /laura" },
          { externalRef: { startsWith: "laura_lead:" } },
          { externalRef: { startsWith: "laura_lead_phone:" } },
          { priorityLabel: { contains: "Lead entrant", mode: "insensitive" } },
        ],
      };
    case "instagram":
      return {
        OR: [
          { sourceLabel: { contains: "Instagram", mode: "insensitive" } },
          { instagramConversations: { some: { channel: "instagram" } } },
        ],
      };
    case "scrape":
      return { source: "SCRAPE" };
    case "import":
      return {
        OR: [
          { sourceLabel: "Import CSV" },
          {
            AND: [
              { source: "IMPORT" },
              { NOT: { externalRef: { startsWith: "self_serve" } } },
              { NOT: { sourceLabel: "laura_essai" } },
            ],
          },
        ],
      };
    case "airtable":
      return { source: "AIRTABLE" };
    default:
      return null;
  }
}

export const GTM_FILTER_ORDER = ["S_A", "S", "S_A_SOURCER", "A", "B", "C", "D"] as const;

export const GTM_FILTER_LABELS: Record<string, string> = {
  S_A: "S + A · Prioritaires",
  S: "S · Stratégique",
  S_A_SOURCER: "S à sourcer",
  A: "A · Prioritaire",
  B: "B · Assisté",
  C: "C · Produit",
  D: "D · Self-serve",
};

export function buildGtmWhere(gtm: string | undefined): Prisma.SalonWhereInput | null {
  if (!gtm) return null;
  if (gtm === "S_A") return { gtmPriority: { in: ["S", "S_A_SOURCER", "A"] } };
  if (isFitPriority(gtm)) return { gtmPriority: gtm };
  return null;
}

export type AcquisitionChannelFilterKey = "ads" | "organic";

export const CHANNEL_FILTER_LABELS: Record<AcquisitionChannelFilterKey, string> = {
  ads: "Ads (payant)",
  organic: "Organique",
};

export function buildChannelWhere(channel: string | undefined): Prisma.SalonWhereInput | null {
  if (channel === "ads") return { acquisitionChannel: "ADS" };
  if (channel === "organic") return { acquisitionChannel: "ORGANIC" };
  return null;
}

/**
 * Validates a `back` query parameter returned to `/salons` so users keep their
 * active filters when clicking `← Salons` without allowing open redirects.
 */
export function safeSalonsBackHref(raw: string | undefined): string {
  if (!raw) return "/salons";
  const trimmed = raw.trim();
  if (trimmed === "/salons" || trimmed.startsWith("/salons?")) {
    return trimmed;
  }
  return "/salons";
}
