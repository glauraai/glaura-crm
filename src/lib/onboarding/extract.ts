/**
 * Haiku-based salon-data extractor (Step P2 of the onboarding pipeline).
 *
 * Input: the fully-expanded page HTML produced by `expandSalonPage()`
 * (see ./expand.ts). Output: a validated `SalonExtract` object describing
 * the salon (name/address/phone/bio/images/hours), its services, best-effort
 * staff names, and (optionally) reviews.
 *
 * Two stages:
 *   1. `trimHtmlForExtraction()` — deterministic, no LLM. Uses cheerio to
 *      pull the handful of fields we actually need (schema.org JSON-LD when
 *      present, microdata ids, and the deterministic collector element the
 *      expander leaves behind for Treatwell) out of the ~1.4-1.9MB expanded
 *      HTML and renders them as a compact plain-text block. This is what
 *      keeps the Haiku call small and cheap.
 *   2. `extractSalon()` — sends that trimmed text to `claude-haiku-5-5`
 *      with a Zod structured-output schema and returns the parsed result.
 *
 * Plain TS module (no Next.js imports) so it can run from a CLI script or a
 * worker, same as expand.ts.
 */

import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { runLunaStructured, withAnthropicFallback } from "@/lib/llm/fallback";
import { GLAURA_CATEGORY_NAMES } from "./categories";
import type { SourceType } from "./expand";

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

// Intentionally loose: no min/max/length constraints, since Anthropic
// structured outputs only support a subset of JSON Schema keywords.
const DayHoursSchema = z.union([
  z.object({ open: z.string(), close: z.string() }),
  z.literal("closed"),
]);

const HoursSchema = z.object({
  Mon: DayHoursSchema.nullable().optional(),
  Tue: DayHoursSchema.nullable().optional(),
  Wed: DayHoursSchema.nullable().optional(),
  Thu: DayHoursSchema.nullable().optional(),
  Fri: DayHoursSchema.nullable().optional(),
  Sat: DayHoursSchema.nullable().optional(),
  Sun: DayHoursSchema.nullable().optional(),
});

const ServiceItemSchema = z.object({
  service_name: z.string(),
  // The on-page category heading, verbatim French (e.g. "PRESTATIONS HOMMES").
  subcategory_name: z.string(),
  // Best-fit Glaura top-level category (one of the 7 fixed names); mapped to a
  // Firestore category_id downstream (see categories.ts).
  category: z.enum(GLAURA_CATEGORY_NAMES),
  // Verbatim French description; may be "" when the page has none.
  service_details: z.string(),
  // 0 for "sur devis" / unknown pricing.
  service_price: z.number(),
  duration_minutes: z.number().nullable(),
});

const ReviewItemSchema = z.object({
  author: z.string(),
  rating: z.number().nullable(),
  text: z.string(),
  date: z.string().nullable().optional(),
});

export const SalonExtractSchema = z.object({
  salon: z.object({
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    bio: z.string().nullable(),
    images: z.array(z.string()),
    hours: HoursSchema,
  }),
  services: z.array(ServiceItemSchema),
  // Best-effort; the expander does not reliably capture staff, so this may
  // be an empty array.
  staff: z.array(z.string()),
  reviews: z.array(ReviewItemSchema).nullable().optional(),
});

/**
 * A per-service option ("variant") — for Planity this is a "Finition …" or
 * "Supplément …" row that shares a subcategory with the base service. These
 * are NOT part of the Haiku schema: they're parsed deterministically from the
 * page DOM (see `extractPlanityOptionGraph`) and merged onto the Haiku result
 * in `extractSalon`. Price/duration are the option row's OWN values; the
 * downstream builder combines them with the base service (base price already
 * includes the default finition, e.g. "séchage inclus").
 */
export type ServiceOption = {
  name: string;
  price: number;
  duration_minutes: number | null;
};

/** A Haiku-extracted service, enriched with deterministic options + page order. */
export type ExtractedService = z.infer<typeof ServiceItemSchema> & {
  /** Section-shared options attached to this base service (may be absent/empty). */
  options?: ServiceOption[];
  /** 0-based index of this service's subcategory on the page (for stable ordering). */
  subcategory_order?: number;
  /** Staff the source page lists for this service (Booksy); absent = everyone. */
  staff_names?: string[];
};

/** The Haiku output, with services widened to carry deterministic options + order. */
export type SalonExtract = Omit<z.infer<typeof SalonExtractSchema>, "services"> & {
  services: ExtractedService[];
};
export type DayKey = (typeof DAY_KEYS)[number];

// ---------------------------------------------------------------------------
// Trimming — shared intermediate shape
// ---------------------------------------------------------------------------

const MAX_IMAGES = 24;
const MAX_REVIEWS = 20;

type TrimmedService = {
  name: string;
  category: string;
  duration: string;
  price: string;
  description: string;
};

type TrimmedReview = {
  author: string;
  rating: number | null;
  text: string;
  date: string | null;
};

type TrimmedSalonData = {
  name: string;
  address: string | null;
  phone: string | null;
  bio: string | null;
  images: string[];
  hoursLines: string[];
  services: TrimmedService[];
  staff: string[];
  reviews: TrimmedReview[];
};

function safeJsonParse<T>(text: string | null | undefined): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Shared by Planity and Treatwell — both use the schema.org PostalAddress shape. */
function formatPostalAddress(address: unknown): string | null {
  if (!address || typeof address !== "object") return null;
  const a = address as Record<string, unknown>;
  const parts = [a.streetAddress, a.postalCode, a.addressLocality].filter(
    (p): p is string => typeof p === "string" && p.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(" ") : null;
}

function findTelHref($: CheerioAPI): string | null {
  const href = $('a[href^="tel:"]').first().attr("href");
  return href ? href.replace(/^tel:/, "").trim() : null;
}

function groupServicesByCategory(services: readonly TrimmedService[]): Array<[string, TrimmedService[]]> {
  const grouped = services.reduce<Record<string, TrimmedService[]>>((acc, svc) => {
    const key = svc.category || "";
    return { ...acc, [key]: [...(acc[key] ?? []), svc] };
  }, {});
  return Object.entries(grouped);
}

function renderTrimmedText(data: TrimmedSalonData, sourceType: SourceType): string {
  const lines: string[] = [
    `SOURCE: ${sourceType}`,
    `SALON NAME: ${data.name || "(unknown)"}`,
    `ADDRESS: ${data.address ?? "(unknown)"}`,
    `PHONE: ${data.phone ?? "(unknown)"}`,
    `BIO: ${data.bio ?? "(none)"}`,
    "",
    "HOURS:",
    ...(data.hoursLines.length > 0 ? data.hoursLines.map((l) => `- ${l}`) : ["- (not found)"]),
    "",
    "IMAGES:",
    ...(data.images.length > 0 ? data.images.map((u) => `- ${u}`) : ["- (none found)"]),
    "",
    "SERVICES:",
  ];

  const byCategory = groupServicesByCategory(data.services);
  if (byCategory.length === 0) {
    lines.push("(no services found)");
  } else {
    for (const [category, items] of byCategory) {
      lines.push(`## ${category || UNCATEGORIZED_HEADING}`);
      for (const item of items) {
        const desc = item.description ? ` | ${item.description}` : "";
        lines.push(`- ${item.name} | duration: ${item.duration || "?"} | price: ${item.price || "?"}${desc}`);
      }
    }
  }

  lines.push("", "STAFF:");
  lines.push(...(data.staff.length > 0 ? data.staff.map((s) => `- ${s}`) : ["- (none found)"]));

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Planity
// ---------------------------------------------------------------------------

function extractPlanityLdJson($: CheerioAPI): Record<string, unknown> | null {
  return safeJsonParse<Record<string, unknown>>($('script[type="application/ld+json"]').first().html());
}

// --- Planity option / variant detection (deterministic, no LLM) ------------

function normKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * True when a Planity row is a shared option/add-on ("Finition Silk Press",
 * "Supplément cheveux longs") rather than a standalone bookable service. On
 * Planity these cannot be booked alone — they attach to the base services in
 * their subcategory.
 */
function isPlanityOptionName(name: string): boolean {
  const n = normKey(name);
  return n.startsWith("finition") || n.startsWith("supplement");
}

/** Diagnostics / pre-consultations never take a finition option. */
function isNonOptionableBase(name: string): boolean {
  return normKey(name).startsWith("diagnostic");
}

/** "190 €" → 190; "de 70 € à 120 €" → 70; "Sur devis" / "" → 0. */
function parsePlanityPrice(raw: string): number {
  const m = raw.replace(/ /g, " ").match(/(\d+(?:[.,]\d+)?)/);
  return m ? Math.round(Number(m[1].replace(",", "."))) : 0;
}

/** "1h30" → 90, "1h" → 60, "45min" → 45, range → first value, else null. */
function parsePlanityDuration(raw: string): number | null {
  const first = (raw.split(/[-–]/)[0] ?? "").trim();
  const hm = first.match(/(\d+)\s*h\s*(\d+)?/i);
  if (hm) return Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0);
  const min = first.match(/(\d+)\s*min/i);
  if (min) return Number(min[1]);
  const bare = first.match(/^(\d+)$/);
  return bare ? Number(bare[1]) : null;
}

export type PlanityOptionGraph = {
  /** key `${normSubcategory}||${normServiceName}` → the base service's options. */
  optionsByService: Map<string, ServiceOption[]>;
  /** `normSubcategory` → 0-based page order index. */
  orderBySubcategory: Map<string, number>;
};

/**
 * Deterministically derives, from the expanded Planity DOM, (a) the page order
 * of each subcategory and (b) the section-shared options ("Finition …" /
 * "Supplément …" rows) attached to each base service in that subcategory.
 * Diagnostics are excluded from receiving options. Sections with no option
 * rows contribute only an order index. Merged onto the Haiku result in
 * `extractSalon` — Haiku itself never sees option rows.
 */
export function extractPlanityOptionGraph($: CheerioAPI): PlanityOptionGraph {
  const optionsByService = new Map<string, ServiceOption[]>();
  const orderBySubcategory = new Map<string, number>();

  $('[id$="-service-item"]').each((sectionIdx, wrapperEl) => {
    const $wrapper = $(wrapperEl);
    const subKey = normKey($wrapper.find("h3").first().text().trim());
    if (subKey && !orderBySubcategory.has(subKey)) orderBySubcategory.set(subKey, sectionIdx);

    const baseNames: string[] = [];
    const options: ServiceOption[] = [];
    $wrapper.find('li[itemtype="https://schema.org/Offer"]').each((_, li) => {
      const $li = $(li);
      const name = $li.find('[id^="service-name-"]').first().text().trim();
      if (!name) return;
      if (isPlanityOptionName(name)) {
        options.push({
          name,
          price: parsePlanityPrice($li.find('[id*="-price"]').first().text().trim()),
          duration_minutes: parsePlanityDuration($li.find('[id*="-duration"]').first().text().trim()),
        });
      } else if (!isNonOptionableBase(name)) {
        baseNames.push(name);
      }
    });

    if (options.length === 0) return;
    for (const baseName of baseNames) {
      optionsByService.set(`${subKey}||${normKey(baseName)}`, options);
    }
  });

  return { optionsByService, orderBySubcategory };
}

function extractPlanityServices($: CheerioAPI): TrimmedService[] {
  const services: TrimmedService[] = [];

  const pushOfferLi = ($li: ReturnType<CheerioAPI>, category: string) => {
    const name = $li.find('[id^="service-name-"]').first().text().trim();
    if (!name) return;
    // Skip "Finition …" / "Supplément …" rows — they are section-shared options
    // folded into their base services' `variants` downstream (see
    // extractPlanityOptionGraph). Emitting them as standalone services is what
    // produced the duplicate "Service already exists" skips on the first run.
    if (isPlanityOptionName(name)) return;
    const duration = $li.find('[id*="-duration"]').first().text().trim();
    const price = $li.find('[id*="-price"]').first().text().trim();
    const description = $li.find('[class*="description"]').first().text().trim();
    services.push({ name, category, duration, price, description });
  };

  const wrappers = $('[id$="-service-item"]');
  if (wrappers.length > 0) {
    wrappers.each((_, wrapperEl) => {
      const $wrapper = $(wrapperEl);
      const category = $wrapper.find("h3").first().text().trim();
      $wrapper.find('li[itemtype="https://schema.org/Offer"]').each((_, li) => {
        pushOfferLi($(li), category);
      });
    });
  } else {
    // Fallback for pages that don't use the "*-service-item" wrapper id
    // convention — category is unknown per offer in this path.
    $('li[itemtype="https://schema.org/Offer"]').each((_, li) => {
      pushOfferLi($(li), "");
    });
  }

  return services;
}

// Generic beauty-service words that mark a Planity "booking calendar" named
// after a service (e.g. "Soin Cils") rather than a real practitioner. Curated
// (NOT derived from the salon's own services — practitioners are often named in
// service titles, which would wrongly filter them out). A name is treated as a
// service calendar only when *every* one of its words is in this set.
const SERVICE_CALENDAR_WORDS = new Set([
  "soin", "soins", "cil", "cils", "ongle", "ongles", "coiffure", "coiffeur",
  "coloration", "coupe", "brushing", "epilation", "epil", "cire", "massage",
  "maquillage", "makeup", "visage", "corps", "spa", "regard", "rehaussement",
  "extension", "extensions", "pose", "depose", "teinture", "sourcil", "sourcils",
  "manucure", "pedicure", "beaute", "institut", "forfait", "prestation", "gel",
  "vernis", "semi", "permanente", "lissage", "balayage", "meche", "meches",
  "chignon", "barbe", "barbier", "hammam", "gommage", "modelage", "nail", "nails",
  "lash", "lashes", "brow", "brows", "microblading", "micropigmentation",
  "peeling", "teint", "french", "capillaire", "defrisage", "tresse", "tresses",
  "tissage", "perruque", "onglerie", "esthetique", "epilations",
  // Booking-slot calendars that aren't a person.
  "rdv", "rendez", "vous", "dispo", "disponibilite", "libre", "reservation",
]);

// French joining words to drop when tokenising a name.
const NAME_STOPWORDS = new Set(["de", "des", "du", "la", "le", "les", "et", "aux", "au"]);

function nameTokens(value: string): string[] {
  return normKey(value)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !NAME_STOPWORDS.has(t));
}

/** A name is a service-named calendar when every word is a generic beauty term. */
function isServiceCalendar(name: string): boolean {
  const tokens = nameTokens(name);
  if (tokens.length === 0) return true; // no usable name
  return tokens.every((t) => SERVICE_CALENDAR_WORDS.has(t));
}

/** Trim, dedupe, and drop service-named calendars from raw collaborateur names. */
function keepRealStaffNames(rawNames: readonly string[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawNames) {
    const name = (raw || "").trim();
    const key = normKey(name);
    if (!name || seen.has(key) || isServiceCalendar(name)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

/**
 * Real practitioners from Planity's "Collaborateurs" card:
 *   .business_calendars_calendarItem-* > … .business_calendars_text-* = name
 * Deterministic (no LLM); drops service-named calendars (e.g. "Soin Cils").
 */
export function extractPlanityCollaborateurs($: CheerioAPI): string[] {
  const raw: string[] = [];
  $('[class*="business_calendars_calendarItem"]').each((_, el) => {
    raw.push($(el).find('[class*="business_calendars_text"]').first().text());
  });
  return keepRealStaffNames(raw);
}

/**
 * Real practitioners from Treatwell's "Rencontrez l'équipe" section:
 *   .VenueTeamSection… .TeamListItemHeading-module--name-* = name (e.g. "Thiba").
 * Not in the page JSON-LD, so read from the DOM. Deterministic; same filter.
 */
export function extractTreatwellStaff($: CheerioAPI): string[] {
  const raw: string[] = [];
  $('[class*="TeamListItemHeading-module--name"]').each((_, el) => {
    raw.push($(el).text());
  });
  return keepRealStaffNames(raw);
}

function parsePlanity($: CheerioAPI): TrimmedSalonData {
  const ld = extractPlanityLdJson($);

  const name =
    (typeof ld?.name === "string" ? ld.name.trim() : "") ||
    $('[itemtype="https://schema.org/HairSalon"] [itemprop="name"]').first().text().trim() ||
    $("h1").first().text().trim();

  const address = formatPostalAddress(ld?.address);
  const phone = typeof ld?.telephone === "string" ? ld.telephone : findTelHref($);
  const bio = typeof ld?.description === "string" ? ld.description.trim() : null;

  const images = new Set<string>();
  const ldImage = ld?.image;
  if (typeof ldImage === "string") images.add(ldImage);
  if (Array.isArray(ldImage)) {
    for (const url of ldImage) if (typeof url === "string") images.add(url);
  }
  $("[itemprop='image']").each((_, el) => {
    const content = $(el).attr("content");
    if (content) images.add(content);
  });
  $('img[src*="cloudinary.com/planity"]').each((_, el) => {
    const src = $(el).attr("src");
    if (src) images.add(src);
  });

  const hoursLines: string[] = [];
  $('[class*="opening_hours-module_row"]').each((_, el) => {
    const $row = $(el);
    const day = $row.find('[class*="opening_hours-module_day"]').first().text().trim();
    const time = $row.find('[class*="opening_hours-module_time"]').first().text().trim();
    if (day) hoursLines.push(`${day}: ${time || "?"}`);
  });

  const reviewsRaw = Array.isArray(ld?.review) ? ld.review : [];
  const reviews: TrimmedReview[] = reviewsRaw.slice(0, MAX_REVIEWS).map((r): TrimmedReview => {
    const review = r as Record<string, unknown>;
    const author = review.author as Record<string, unknown> | undefined;
    const reviewRating = review.reviewRating as Record<string, unknown> | undefined;
    return {
      author: typeof author?.name === "string" ? author.name : "Anonyme",
      rating: typeof reviewRating?.ratingValue === "number" ? reviewRating.ratingValue : null,
      text: typeof review.reviewBody === "string" ? review.reviewBody.trim() : "",
      date: typeof review.datePublished === "string" ? review.datePublished : null,
    };
  });

  const services = extractPlanityServices($);

  return {
    name,
    address,
    phone,
    bio,
    images: Array.from(images).slice(0, MAX_IMAGES),
    hoursLines,
    services,
    // Real practitioners from the Collaborateurs card (service-named calendars
    // filtered out). The authoritative value is re-derived in mergePlanityOptions.
    staff: extractPlanityCollaborateurs($),
    reviews,
  };
}

// ---------------------------------------------------------------------------
// Treatwell
// ---------------------------------------------------------------------------

function extractTreatwellBusiness($: CheerioAPI): Record<string, unknown> | null {
  const ld = safeJsonParse<{ "@graph"?: unknown[] }>($('script[type="application/ld+json"]').first().html());
  const graph = ld?.["@graph"];
  if (!Array.isArray(graph)) return null;
  const business = graph.find(
    (node) => typeof node === "object" && node !== null && (node as Record<string, unknown>)["@type"] === "HealthAndBeautyBusiness",
  );
  return (business as Record<string, unknown> | undefined) ?? null;
}

/** "PT30M" -> "30min", "PT1H" -> "1h", "PT1H30M" -> "1h30", "" on no match. */
function isoDurationToText(iso: string): string {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(iso.trim());
  if (!match) return "";
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours && minutes) return `${hours}h${minutes}`;
  if (hours) return `${hours}h`;
  if (minutes) return `${minutes}min`;
  return "";
}

/** Handles both a single ISO 8601 duration and a "PT55M - PT1H" range. */
function formatIsoDuration(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const parts = value.split("-").map((p) => isoDurationToText(p.trim())).filter(Boolean);
  return parts.join(" - ");
}

function formatTreatwellPrice(offer: Record<string, unknown>): string {
  if (typeof offer.price === "string" || typeof offer.price === "number") {
    return `${offer.price} €`;
  }
  if (offer.lowPrice != null && offer.highPrice != null) {
    return `de ${offer.lowPrice} € à ${offer.highPrice} €`;
  }
  return "Sur devis";
}

function extractTreatwellServices(business: Record<string, unknown> | null): TrimmedService[] {
  const services: TrimmedService[] = [];
  const catalog = business?.hasOfferCatalog as Record<string, unknown> | undefined;
  const categories = catalog?.itemListElement;
  if (!Array.isArray(categories)) return services;

  for (const cat of categories) {
    const category = cat as Record<string, unknown>;
    const categoryName = typeof category.name === "string" ? category.name.trim() : "";
    const offers = category.itemListElement;
    if (!Array.isArray(offers)) continue;

    for (const offerRaw of offers) {
      const offer = offerRaw as Record<string, unknown>;
      const itemOffered = offer.itemOffered as Record<string, unknown> | undefined;
      const name = typeof itemOffered?.name === "string" ? itemOffered.name.trim() : "";
      if (!name) continue;
      const description = typeof itemOffered?.description === "string" ? itemOffered.description.trim() : "";
      const additionalProperty = itemOffered?.additionalProperty as Record<string, unknown> | undefined;
      const duration = formatIsoDuration(additionalProperty?.value);
      const price = formatTreatwellPrice(offer);
      services.push({ name, category: categoryName, duration, price, description });
    }
  }

  return services;
}

/**
 * "Monday: 10:00 - 19:30" lines from a schema.org business node's
 * `openingHoursSpecification` (Treatwell and Booksy both ship it in JSON-LD).
 */
function schemaOrgHoursLines(business: Record<string, unknown> | null): string[] {
  const raw = business?.openingHoursSpecification;
  const specs = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const lines: string[] = [];

  for (const specRaw of specs) {
    const spec = specRaw as Record<string, unknown>;
    const dayOfWeek = spec.dayOfWeek;
    const days = Array.isArray(dayOfWeek) ? dayOfWeek : dayOfWeek ? [dayOfWeek] : [];
    const opens = typeof spec.opens === "string" ? spec.opens : "?";
    const closes = typeof spec.closes === "string" ? spec.closes : "?";
    for (const day of days) {
      if (typeof day === "string") lines.push(`${day}: ${opens} - ${closes}`);
    }
  }

  return lines;
}

function parseTreatwell($: CheerioAPI): TrimmedSalonData {
  const business = extractTreatwellBusiness($);

  const name =
    (typeof business?.name === "string" ? business.name.trim() : "") || $("h1").first().text().trim();
  const address = formatPostalAddress(business?.address);
  const phone = typeof business?.telephone === "string" ? business.telephone : findTelHref($);
  const bio = typeof business?.description === "string" ? business.description.trim() : null;

  const images = new Set<string>();
  const ldImages = business?.image;
  if (Array.isArray(ldImages)) {
    for (const url of ldImages) if (typeof url === "string") images.add(url);
  } else if (typeof ldImages === "string") {
    images.add(ldImages);
  }

  const reviewsRaw = Array.isArray(business?.review) ? business.review : [];
  const reviews: TrimmedReview[] = reviewsRaw.slice(0, MAX_REVIEWS).map((r): TrimmedReview => {
    const review = r as Record<string, unknown>;
    const author = review.author as Record<string, unknown> | undefined;
    const reviewRating = review.reviewRating as Record<string, unknown> | undefined;
    return {
      author: typeof author?.name === "string" ? author.name : "Client",
      rating: typeof reviewRating?.ratingValue === "number" ? reviewRating.ratingValue : null,
      text: typeof review.reviewBody === "string" ? review.reviewBody.trim() : "",
      date: typeof review.datePublished === "string" ? review.datePublished : null,
    };
  });

  return {
    name,
    address,
    phone,
    bio,
    images: Array.from(images).slice(0, MAX_IMAGES),
    hoursLines: schemaOrgHoursLines(business),
    services: extractTreatwellServices(business),
    // Real practitioners from the "Rencontrez l'équipe" DOM section (not in JSON-LD).
    staff: extractTreatwellStaff($),
    reviews,
  };
}

// ---------------------------------------------------------------------------
// Generic fallback (acuity / unrecognized sources — out of scope for P2, but
// keeps trimHtmlForExtraction total over SourceType).
// ---------------------------------------------------------------------------

function parseGeneric($: CheerioAPI): TrimmedSalonData {
  const images = new Set<string>();
  $("img[src]").each((_, el) => {
    const src = $(el).attr("src");
    if (src) images.add(src);
  });

  return {
    name: $("h1").first().text().trim(),
    address: null,
    phone: findTelHref($),
    bio: null,
    images: Array.from(images).slice(0, MAX_IMAGES),
    hoursLines: [],
    services: [],
    staff: [],
    reviews: [],
  };
}

// ---------------------------------------------------------------------------
// Acuity (*.as.me / acuityscheduling.com)
// ---------------------------------------------------------------------------

// Acuity ships its whole catalogue as an inline `"appointmentTypes"` JSON blob
// in the page HTML (plain-fetchable — read from the raw html, not the cheerio
// tree, whose scripts are stripped by trimHtmlForExtraction). Services and
// gallery images are deterministic, and the inline `"calendars"` JSON (keyed by
// location) gives staff names and the address. The salon NAME and HOURS are NOT
// on the page (name comes from the CRM salon, hours live in an on-page image),
// so we leave name empty (create-account falls back to the CRM hint) and hours blank.

type AcuityAppointmentType = {
  name?: string;
  price?: string | number;
  duration?: string | number;
  description?: string;
  active?: boolean;
};

/** Balanced-brace slice from `startBrace`, string-content aware. */
function sliceBalancedObject(str: string, startBrace: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let k = startBrace; k < str.length; k += 1) {
    const c = str[k];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return str.slice(startBrace, k + 1);
    }
  }
  return null;
}

/** Parse the inline `"appointmentTypes"` JSON object from raw Acuity HTML. */
function parseAcuityAppointmentTypes(html: string): Record<string, AcuityAppointmentType[]> {
  const keyAt = html.indexOf('"appointmentTypes"');
  if (keyAt < 0) return {};
  const objStart = html.indexOf("{", keyAt);
  const slice = objStart < 0 ? null : sliceBalancedObject(html, objStart);
  return slice ? safeJsonParse<Record<string, AcuityAppointmentType[]>>(slice) ?? {} : {};
}

type AcuityCalendar = { id?: string | number; name?: string };

/** Parse the inline `"calendars"` JSON object (location -> calendars) from raw Acuity HTML. */
function parseAcuityCalendars(html: string): Record<string, AcuityCalendar[]> {
  const keyAt = html.indexOf('"calendars"');
  if (keyAt < 0) return {};
  const objStart = html.indexOf("{", keyAt);
  const slice = objStart < 0 ? null : sliceBalancedObject(html, objStart);
  return slice ? safeJsonParse<Record<string, AcuityCalendar[]>>(slice) ?? {} : {};
}

/** Staff names (every real calendar, deduped) and the first non-empty location. */
function acuityStaffAndAddress(html: string): { staff: string[]; address: string | null } {
  const staff = new Set<string>();
  let address: string | null = null;
  for (const [location, calendars] of Object.entries(parseAcuityCalendars(html))) {
    const loc = location.replace(/\s+/g, " ").trim();
    if (!loc || !Array.isArray(calendars)) continue;
    address ??= loc;
    for (const c of calendars) {
      const name = typeof c.name === "string" ? c.name.trim() : "";
      if (name && c.id !== "any") staff.add(name);
    }
  }
  return { staff: [...staff], address };
}

/** Acuity salon photos: CDN uploads embedded in the page (prefer JPEG over PNG). */
function scrapeAcuityImages(html: string): string[] {
  const unescaped = html.replace(/\\\//g, "/");
  const urls = [
    ...unescaped.matchAll(/https:\/\/cdn-s\.acuityscheduling\.com\/upload-[A-Za-z0-9]+\.(?:jpe?g|png)/gi),
  ].map((m) => m[0]);
  const deduped = [...new Set(urls)];
  const jpegs = deduped.filter((u) => /\.jpe?g$/i.test(u));
  return (jpegs.length > 0 ? jpegs : deduped).slice(0, MAX_IMAGES);
}

/** Deterministic Acuity trim: services + images from the inline JSON. */
function parseAcuity(html: string): TrimmedSalonData {
  const grouped = parseAcuityAppointmentTypes(html);
  const services: TrimmedService[] = [];
  for (const [subcategory, items] of Object.entries(grouped)) {
    if (!Array.isArray(items)) continue;
    for (const t of items) {
      const svcName = typeof t.name === "string" ? t.name.trim() : "";
      if (!svcName || t.active === false) continue;
      const durationMin = Number(t.duration);
      const priceNum = Number(t.price);
      services.push({
        name: svcName,
        category: subcategory.trim(),
        duration: Number.isFinite(durationMin) && durationMin > 0 ? `${durationMin}min` : "",
        price: Number.isFinite(priceNum) && priceNum > 0 ? `${priceNum} €` : "",
        description: typeof t.description === "string" ? t.description.trim() : "",
      });
    }
  }
  const { staff, address } = acuityStaffAndAddress(html);
  return {
    name: "", // not on the page — create-account falls back to the CRM salon name
    address,
    phone: null,
    bio: null,
    images: scrapeAcuityImages(html),
    hoursLines: [], // Acuity salons put hours in an on-page image, not the DOM
    services,
    staff,
    reviews: [],
  };
}

// ---------------------------------------------------------------------------
// Booksy (booksy.com)
// ---------------------------------------------------------------------------

// Booksy renders its business as schema.org JSON-LD (a *Salon node with
// `makesOffer`). The JSON-LD survives trimHtmlForExtraction (which keeps
// application/ld+json), so we read it from the cheerio tree. Offers carry a
// name + price only; sections, durations and staff come from the Nuxt payload
// (see extractBooksyServiceDetails). Salon name, address, geo and photos come
// from the same node.

type BooksyOffer = { name?: string; price?: number | string; priceCurrency?: string; image?: string };
type BooksyBusiness = {
  "@type"?: string | string[];
  name?: string;
  telephone?: string;
  description?: string;
  address?: unknown;
  image?: string | string[];
  makesOffer?: BooksyOffer[];
  openingHoursSpecification?: unknown;
};

const BOOKSY_BUSINESS_TYPES = new Set([
  "NailSalon", "HairSalon", "BeautySalon", "HealthAndBeautyBusiness", "DaySpa", "LocalBusiness",
]);

/** First JSON-LD node that looks like the salon business (has makesOffer or a salon @type). */
function findBooksyBusiness($: CheerioAPI): BooksyBusiness | null {
  let found: BooksyBusiness | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    const parsed = safeJsonParse<unknown>($(el).html());
    const nodes = Array.isArray(parsed) ? parsed : [parsed];
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const n = node as BooksyBusiness;
      const types = Array.isArray(n["@type"]) ? n["@type"] : n["@type"] ? [n["@type"]] : [];
      if (Array.isArray(n.makesOffer) || types.some((t) => BOOKSY_BUSINESS_TYPES.has(t))) {
        found = n;
        return;
      }
    }
  });
  return found;
}

function booksyImages(image: string | string[] | undefined): string[] {
  if (!image) return [];
  const arr = Array.isArray(image) ? image : [image];
  return arr.filter((u): u is string => typeof u === "string").slice(0, MAX_IMAGES);
}

// Staff are NOT in the JSON-LD: they live in the Nuxt state, shipped as a
// devalue payload in <script id="__NUXT_DATA__"> — one flat JSON array where
// every object/array member is an index into that array, and reactive values
// are wrapped as ["ShallowReactive", i]. We walk only the fixed path
// root.data["business:<id>"].staff[] (no generic recursion, so cyclic refs
// cannot loop) and keep staffers of type "S" (people; "R" = resources).

const NUXT_WRAPPERS = new Set(["ShallowReactive", "Reactive", "ShallowRef", "Ref"]);
const MAX_WRAPPER_HOPS = 8;

function readNuxtPayload(html: string): unknown[] | null {
  const raw = cheerio.load(html)("script#__NUXT_DATA__").first().html();
  const parsed = safeJsonParse<unknown>(raw);
  return Array.isArray(parsed) ? parsed : null;
}

/** Value at payload index `ref`, with reactive wrappers unwrapped. */
function nuxtValue(payload: readonly unknown[], ref: unknown): unknown {
  let current = ref;
  for (let hop = 0; hop <= MAX_WRAPPER_HOPS; hop++) {
    if (typeof current !== "number" || !Number.isInteger(current) || current < 0 || current >= payload.length) return undefined;
    const value = payload[current];
    const isWrapper = Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && NUXT_WRAPPERS.has(value[0]);
    if (!isWrapper) return value;
    current = value[1];
  }
  return undefined;
}

function nuxtObject(payload: readonly unknown[], ref: unknown): Record<string, unknown> | null {
  const value = nuxtValue(payload, ref);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Real practitioners from the Booksy business's Nuxt `staff` list. Deterministic. */
export function extractBooksyStaff(html: string): string[] {
  const payload = readNuxtPayload(html);
  if (!payload) return [];
  const data = nuxtObject(payload, nuxtObject(payload, 0)?.data);
  const businessKey = Object.keys(data ?? {}).find((key) => key.startsWith("business:"));
  const business = businessKey ? nuxtObject(payload, data?.[businessKey]) : null;
  const staffRefs = nuxtValue(payload, business?.staff);
  if (!Array.isArray(staffRefs)) return [];

  const raw = staffRefs.flatMap((ref) => {
    const staffer = nuxtObject(payload, ref);
    const name = nuxtValue(payload, staffer?.name);
    const type = nuxtValue(payload, staffer?.type);
    return typeof name === "string" && (type === undefined || type === "S") ? [name] : [];
  });
  return keepRealStaffNames(raw);
}

const booksyServiceKey = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");

/** One service as Booksy lists it in its Nuxt `serviceCategories`, in page order. */
export type BooksyServiceDetail = {
  /** Normalized service name (see `booksyServiceKey`). */
  key: string;
  /** The Booksy section heading the service sits under. */
  category: string;
  /** Duration of the service's first variant (its default option); null when absent. */
  durationMinutes: number | null;
  /** Staff names that can perform any of the service's variants, in staff-list order. */
  staff: string[];
};

/** Booksy staffer id → name, for people only ("R" = resources). */
function booksyStaffById(payload: readonly unknown[], business: Record<string, unknown> | null): Map<unknown, string> {
  const refs = nuxtValue(payload, business?.staff);
  if (!Array.isArray(refs)) return new Map();
  return new Map(
    refs.flatMap((ref) => {
      const staffer = nuxtObject(payload, ref);
      const name = nuxtValue(payload, staffer?.name);
      const type = nuxtValue(payload, staffer?.type);
      return typeof name === "string" && name.trim() && (type === undefined || type === "S")
        ? [[nuxtValue(payload, staffer?.id), name.trim()] as const]
        : [];
    }),
  );
}

/** The service's first-variant duration and the staff across all its variants. */
function booksyVariantDetails(
  payload: readonly unknown[],
  service: Record<string, unknown> | null,
  staffById: ReadonlyMap<unknown, string>,
): Pick<BooksyServiceDetail, "durationMinutes" | "staff"> {
  const variantRefs = nuxtValue(payload, service?.variants);
  const variants = Array.isArray(variantRefs) ? variantRefs.map((ref) => nuxtObject(payload, ref)) : [];
  const duration = nuxtValue(payload, variants[0]?.duration);
  const stafferIds = new Set(
    variants.flatMap((variant) => {
      const ids = nuxtValue(payload, variant?.stafferId);
      return Array.isArray(ids) ? ids.map((id) => nuxtValue(payload, id)) : [];
    }),
  );
  return {
    durationMinutes: typeof duration === "number" && duration > 0 ? duration : null,
    staff: [...staffById].filter(([id]) => stafferIds.has(id)).map(([, name]) => name),
  };
}

/**
 * Every service from the Booksy Nuxt `serviceCategories`, in page order, with
 * its section, default duration and staff. The JSON-LD offers carry none of
 * these: without a section the service gets no subcategory (so no agent covers
 * it), and without a duration it can't be booked. Deterministic; [] when the
 * payload is missing.
 */
export function extractBooksyServiceDetails(html: string): BooksyServiceDetail[] {
  const payload = readNuxtPayload(html);
  if (!payload) return [];
  const data = nuxtObject(payload, nuxtObject(payload, 0)?.data);
  const businessKey = Object.keys(data ?? {}).find((key) => key.startsWith("business:"));
  const business = businessKey ? nuxtObject(payload, data?.[businessKey]) : null;
  const categoryRefs = nuxtValue(payload, business?.serviceCategories);
  if (!Array.isArray(categoryRefs)) return [];
  const staffById = booksyStaffById(payload, business);

  return categoryRefs.flatMap((ref) => {
    const category = nuxtObject(payload, ref);
    const categoryName = nuxtValue(payload, category?.name);
    const serviceRefs = nuxtValue(payload, category?.services);
    if (typeof categoryName !== "string" || !categoryName.trim() || !Array.isArray(serviceRefs)) return [];
    return serviceRefs.flatMap((serviceRef) => {
      const service = nuxtObject(payload, serviceRef);
      const serviceName = nuxtValue(payload, service?.name);
      const key = typeof serviceName === "string" ? booksyServiceKey(serviceName) : "";
      if (!key) return [];
      return [{ key, category: categoryName.trim(), ...booksyVariantDetails(payload, service, staffById) }];
    });
  });
}

/**
 * Pairs each JSON-LD offer name with its Booksy detail. A name listed in two
 * sections (e.g. the same polish on hands and feet) takes the next unused entry.
 */
function matchBooksyDetails(names: readonly string[], details: readonly BooksyServiceDetail[]): (BooksyServiceDetail | undefined)[] {
  const used = new Set<number>();
  return names.map((name) => {
    const key = booksyServiceKey(name);
    const index = details.findIndex((detail, i) => !used.has(i) && detail.key === key);
    if (index < 0) return details.find((detail) => detail.key === key);
    used.add(index);
    return details[index];
  });
}

/**
 * Applies the deterministic Booksy durations and staff onto the Haiku services,
 * matched by (name, section). Durations from Booksy win over the model's;
 * services Booksy doesn't list are returned unchanged.
 */
export function mergeBooksyDetails(parsed: SalonExtract, html: string): SalonExtract {
  const details = extractBooksyServiceDetails(html);
  if (details.length === 0) return parsed;
  const used = new Set<number>();
  const services = parsed.services.map((service) => {
    const key = booksyServiceKey(service.service_name);
    const section = booksyServiceKey(service.subcategory_name);
    const pick = (match: (d: BooksyServiceDetail) => boolean) =>
      details.findIndex((detail, i) => !used.has(i) && detail.key === key && match(detail));
    const exact = pick((detail) => booksyServiceKey(detail.category) === section);
    const index = exact >= 0 ? exact : pick(() => true);
    if (index < 0) return service;
    used.add(index);
    const detail = details[index];
    return {
      ...service,
      ...(detail.durationMinutes ? { duration_minutes: detail.durationMinutes } : {}),
      ...(detail.staff.length > 0 ? { staff_names: detail.staff } : {}),
    };
  });
  return { ...parsed, services };
}

function parseBooksy($: CheerioAPI, html: string): TrimmedSalonData {
  const biz = findBooksyBusiness($);
  const offers = (biz?.makesOffer ?? []).filter((offer) => typeof offer?.name === "string" && offer.name.trim());
  const details = matchBooksyDetails(offers.map((offer) => (offer.name as string).trim()), extractBooksyServiceDetails(html));
  const services: TrimmedService[] = [];
  for (const [i, offer] of offers.entries()) {
    const name = (offer.name as string).trim();
    const detail = details[i];
    const priceNum = Number(offer.price);
    services.push({
      name,
      category: detail?.category ?? "",
      duration: detail?.durationMinutes ? `${detail.durationMinutes} min` : "",
      price: Number.isFinite(priceNum) && priceNum > 0 ? `${priceNum} €` : "",
      description: "",
    });
  }
  return {
    name: (biz?.name ?? "").trim(),
    address: formatPostalAddress(biz?.address) ?? addressFromBooksy(biz?.address),
    phone: typeof biz?.telephone === "string" ? biz.telephone.trim() : findTelHref($),
    bio: typeof biz?.description === "string" ? biz.description.trim() : null,
    images: booksyImages(biz?.image),
    hoursLines: schemaOrgHoursLines(biz),
    services,
    staff: extractBooksyStaff(html),
    reviews: [],
  };
}

/** Booksy's streetAddress often already carries "street, postal, city" — use it whole. */
function addressFromBooksy(address: unknown): string | null {
  if (!address || typeof address !== "object") return null;
  const street = (address as Record<string, unknown>).streetAddress;
  return typeof street === "string" && street.trim() ? street.trim() : null;
}

// ---------------------------------------------------------------------------
// Fresha (fresha.com)
// ---------------------------------------------------------------------------

// Fresha ships the whole venue (services grouped by category, address, working
// hours, staff, gallery) in the Next.js `__NEXT_DATA__` JSON blob. That script
// is stripped by trimHtmlForExtraction, so — like Acuity — we read it from the
// raw HTML. The on-page menu is a preview subset of the full catalogue; we
// capture everything present (a human reviewer completes the rest before the
// account is flipped live).

type FreshaItem = {
  name?: string;
  caption?: string; // e.g. "10 min"
  maxInSeconds?: number;
  retailPrice?: { value?: number; currency?: string };
  description?: string;
};
type FreshaEmployee = { name?: string; displayName?: string } | string;
type FreshaReview = { author?: { name?: string } | null; rating?: number | null; text?: string; date?: { iso?: string } };
type FreshaCategory = { name?: string; items?: FreshaItem[] };
type FreshaLocation = {
  name?: string;
  contactNumber?: string;
  description?: string;
  address?: { shortFormatted?: string };
  workingTime?: { days?: Array<{ dayName?: string; isClosed?: boolean; values?: Array<{ value?: string }> }> };
  services?: FreshaCategory[];
  // Live pages ship a GraphQL connection ({ edges: [{ node: { displayName } }] });
  // older samples used a plain array.
  employeeProfiles?: FreshaEmployee[] | { edges?: Array<{ node?: FreshaEmployee }> };
  reviews?: { edges?: Array<{ node?: FreshaReview | null }> };
  galleryDesktopLargeImages?: Array<{ url?: string } | string>;
  galleryModalDesktopLargeImages?: Array<{ url?: string } | string>;
};

function parseFreshaLocation(html: string): FreshaLocation | null {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  const data = safeJsonParse<{ props?: { pageProps?: FreshaPageProps } }>(m[1]);
  const pageProps = data?.props?.pageProps;
  return pageProps?.data?.location ?? dehydratedFreshaLocation(pageProps) ?? null;
}

type FreshaDehydratedQuery = { state?: { data?: { result?: { location?: FreshaLocation | null } } } };
type FreshaPageProps = {
  data?: { location?: FreshaLocation };
  dehydratedState?: { queries?: FreshaDehydratedQuery[] };
};

/** Since 2026-12 Fresha ships the venue inside a dehydrated React Query cache entry. */
function dehydratedFreshaLocation(pageProps: FreshaPageProps | undefined): FreshaLocation | null {
  for (const query of asArray<FreshaDehydratedQuery>(pageProps?.dehydratedState?.queries)) {
    const location = query?.state?.data?.result?.location;
    if (location && typeof location === "object") return location;
  }
  return null;
}

function freshaDuration(item: FreshaItem): string {
  if (typeof item.caption === "string" && item.caption.trim()) return item.caption.trim();
  const secs = Number(item.maxInSeconds);
  return Number.isFinite(secs) && secs > 0 ? `${Math.round(secs / 60)}min` : "";
}

/** Fresha's JSON blob is not always well-typed: fields we expect as arrays can
 *  arrive as objects/null. Coerce defensively before iterating. */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function freshaImages(loc: FreshaLocation): string[] {
  const gallery = asArray<{ url?: string } | string>(
    loc.galleryDesktopLargeImages ?? loc.galleryModalDesktopLargeImages,
  );
  const urls = gallery
    .map((g) => (typeof g === "string" ? g : g?.url))
    .filter((u): u is string => typeof u === "string" && u.length > 0);
  return [...new Set(urls)].slice(0, MAX_IMAGES);
}

/** Reviews as published on the page (a GraphQL connection), verbatim. */
function freshaReviews(loc: FreshaLocation): TrimmedReview[] {
  return asArray<{ node?: FreshaReview | null }>(loc.reviews?.edges)
    .map((edge) => edge?.node)
    .filter((r): r is FreshaReview => r != null && typeof r === "object")
    .slice(0, MAX_REVIEWS)
    .map((r) => ({
      author: typeof r.author?.name === "string" && r.author.name.trim() ? r.author.name.trim() : "Anonyme",
      rating: typeof r.rating === "number" ? r.rating : null,
      text: typeof r.text === "string" ? r.text.trim() : "",
      date: typeof r.date?.iso === "string" ? r.date.iso : null,
    }));
}

function parseFresha(html: string): TrimmedSalonData {
  const loc = parseFreshaLocation(html);
  if (!loc) return parseGeneric(cheerio.load(html));

  const services: TrimmedService[] = [];
  for (const category of asArray<FreshaCategory>(loc.services)) {
    const categoryName = (category.name ?? "").trim();
    for (const item of asArray<FreshaItem>(category.items)) {
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (!name) continue;
      const priceNum = Number(item.retailPrice?.value);
      services.push({
        name,
        category: categoryName,
        duration: freshaDuration(item),
        price: Number.isFinite(priceNum) && priceNum > 0 ? `${priceNum} €` : "",
        description: typeof item.description === "string" ? item.description.trim() : "",
      });
    }
  }

  const hoursLines = asArray<{ dayName?: string; isClosed?: boolean; values?: Array<{ value?: string }> }>(
    loc.workingTime?.days,
  ).map((d) => {
    const day = (d.dayName ?? "").trim();
    if (d.isClosed) return `${day}: Fermé`;
    const times = asArray<{ value?: string }>(d.values).map((v) => v?.value).filter(Boolean).join(", ");
    return `${day}: ${times}`;
  });

  const profiles = loc.employeeProfiles;
  const employees = Array.isArray(profiles)
    ? profiles
    : asArray<{ node?: FreshaEmployee }>(profiles?.edges).map((edge) => edge?.node);
  const staff = employees
    .map((e) => (typeof e === "string" ? e : e?.displayName ?? e?.name))
    .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
    .map((n) => n.trim());

  return {
    name: (loc.name ?? "").trim(),
    address: loc.address?.shortFormatted?.trim() || null,
    phone: typeof loc.contactNumber === "string" ? loc.contactNumber.trim() : null,
    bio: typeof loc.description === "string" ? loc.description.trim() : null,
    images: freshaImages(loc),
    hoursLines,
    services,
    staff,
    reviews: freshaReviews(loc),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Deterministic per-source parse of the expanded page HTML. */
function parseSourcePage(html: string, sourceType: SourceType): TrimmedSalonData {
  const $ = cheerio.load(html);
  // Keep JSON-LD (read by the parsers above) but drop everything else that
  // never contributes text we extract from.
  $("script:not([type='application/ld+json'])").remove();
  $("style, noscript, svg, nav, link, iframe").remove();

  return sourceType === "planity"
    ? parsePlanity($)
    : sourceType === "treatwell"
      ? parseTreatwell($)
      : sourceType === "acuity"
        ? parseAcuity(html)
        : sourceType === "booksy"
          ? parseBooksy($, html)
          : sourceType === "fresha"
            ? parseFresha(html)
            : parseGeneric($);
}

/**
 * Reduces the fully-expanded page HTML (~1.4-1.9MB) to a compact plain-text
 * block containing only what's needed for extraction: salon name, address,
 * phone, opening hours, the full service list (name/duration/price/
 * description per service), and image URLs. Deterministic, no LLM call.
 */
export function trimHtmlForExtraction(html: string, sourceType: SourceType): string {
  return renderTrimmedText(parseSourcePage(html, sourceType), sourceType);
}

/**
 * Reviews exactly as published on the source page (JSON-LD), parsed without
 * any LLM so they can never be rewritten or invented.
 */
export function extractPageReviews(html: string, sourceType: SourceType): TrimmedReview[] {
  return parseSourcePage(html, sourceType).reviews;
}

const EXTRACTION_MODEL = "claude-haiku-5-5";
// Large menus (e.g. a 320-service Planity salon) overflow a 16K cap and the
// structured-output JSON gets truncated mid-string. Haiku 4.5 allows up to 64K
// output tokens; 32K comfortably covers ~500 services with margin. Haiku 5.5
// thinks by default and thinking counts toward this cap, so effort stays "low":
// extraction is mechanical copying, not reasoning.
const MAX_OUTPUT_TOKENS = 32000;

const SYSTEM_PROMPT = `You are a precise data-extraction engine for a beauty-salon booking-page onboarding pipeline.

You will be given a compact, mechanically-trimmed text summary of a salon's booking page (Planity, Treatwell, Booksy, Fresha or Acuity). Extract EXACTLY what is present in the text — never invent, guess, or embellish data.

Rules:
- NEVER translate service names or descriptions. Keep the exact original French text verbatim, including spacing, punctuation and accents.
- subcategory_name is the on-page category heading exactly as given (verbatim French), e.g. "PRESTATIONS HOMMES".
- category: classify each service into EXACTLY ONE of these 7 Glaura categories, returning the name verbatim: "Beauté visage", "Epilation", "Bien Etre", "Nails", "Barber", "Coiffure", "Makeup". Guidance: facials / peeling / microneedling / anti-âge / soin du regard -> "Beauté visage"; body treatments / contouring / massage / spa / sauna / mariage packs / institute "prestations homme" (NOT barber) -> "Bien Etre"; épilation / cire -> "Epilation"; onglerie / manucure / pédicure / mains / pieds -> "Nails"; coupe / brushing / coloration / coiffure -> "Coiffure"; barbershop cuts, taille de barbe -> "Barber"; maquillage -> "Makeup". If ambiguous, pick the closest fit.
- Price parsing: "29 €" -> 29. "Sur devis" or no price given -> 0. A range "de 70 € à 120 €" -> 70 (the lower bound).
- Duration parsing: "45min" -> 45. "1h" -> 60. "1h30" / "1h 30min" -> 90. "2h10" / "2h 10min" -> 130. A range "de 55min à 1h" or "55min - 60min" -> use the lower/first value. If duration is truly unknown, return null.
- Hours are given as lines like "Lundi: 10:00 - 19:00" or "Lundi: Fermé" (French) or "Monday: 10:00 - 20:00" (English). Map each to the hours object's Mon..Sun keys using 24h "HH:MM" times, e.g. { "open": "10:00", "close": "19:00" }, or the literal string "closed" for closed days. Omit a day entirely from the hours object if it is not mentioned at all.
- images: copy the listed CDN image URLs exactly as given.
- staff: best-effort only, names only. If no staff names are present in the text, return an empty array — do not invent names.
- If a field is unknown, return null for it (not an empty string) — except service_details, which may be "" and staff/images/services, which may be an empty array.
- Do not include Instagram links or any social-media data anywhere in the output.
- SKIP entirely (do not output as services): "Carte cadeau" / gift cards, "coaching" / "RDV diagnostic" / "suivi contrôle" consultations, "Devenir modèle" promos, "Choisir à l'institut" placeholders, and packs priced "Sur devis".`;

/**
 * Optional extra free-form context appended to the extraction prompt (e.g. a
 * known salon name to disambiguate, or manual corrections from a prior pass).
 */
export type ExtractSalonHints = string;

export type ExtractSalonOptions = {
  /**
   * Split big catalogs into slices of this many services and extract them in
   * parallel (plus one header call for name/hours/images). Output tokens are
   * the bottleneck: one 160-service call takes ~80s, 9 parallel slices ~10s.
   */
  chunkSize?: number;
};

type RawExtract = z.infer<typeof SalonExtractSchema>;

function buildUserPrompt(trimmed: string, sourceType: SourceType, url: string, hints?: string): string {
  const promptLines = [
    `Source: ${sourceType}`,
    `Page URL: ${url}`,
    hints ? `Additional context: ${hints}` : null,
    "",
    "Extract the salon data from the following page content:",
    "",
    trimmed,
  ];
  return promptLines.filter((line): line is string => line !== null).join("\n");
}

function callExtraction(client: Anthropic, userPrompt: string): Promise<RawExtract> {
  return withAnthropicFallback(
    () => callAnthropicExtraction(client, userPrompt),
    async () => {
      const { output } = await runLunaStructured({
        system: SYSTEM_PROMPT,
        user: userPrompt,
        schema: SalonExtractSchema,
        name: "salon_extract",
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: 600_000,
      });
      return output;
    },
    "onboarding extraction",
  );
}

async function callAnthropicExtraction(client: Anthropic, userPrompt: string): Promise<RawExtract> {
  const response = await client.messages.parse({
    model: EXTRACTION_MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    output_config: { format: zodOutputFormat(SalonExtractSchema), effort: "low" },
    messages: [{ role: "user", content: userPrompt }],
  });
  if (!response.parsed_output) {
    throw new Error(`${EXTRACTION_MODEL} structured-output extraction returned no parsed_output`);
  }
  return response.parsed_output as RawExtract;
}

/** Our own heading for services with no on-page category (not page text). */
const UNCATEGORIZED_HEADING = "(uncategorized)";

/**
 * The model copies headings verbatim, including our placeholder; map it back
 * to "" so it never reaches the salon as a real subcategory.
 */
export function stripPlaceholderSubcategories<T extends { services: { subcategory_name: string }[] }>(extract: T): T {
  return {
    ...extract,
    services: extract.services.map((service) =>
      service.subcategory_name.trim() === UNCATEGORIZED_HEADING ? { ...service, subcategory_name: "" } : service,
    ),
  };
}

/** Splits `items` into consecutive slices of at most `size`. */
export function sliceInChunks<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** Merges the header call (salon/staff) with the per-slice service lists, in page order. */
export function mergeChunkedExtracts(header: RawExtract, slices: readonly RawExtract[]): RawExtract {
  return { ...header, services: slices.flatMap((slice) => slice.services) };
}

async function extractChunked(
  client: Anthropic,
  data: TrimmedSalonData,
  sourceType: SourceType,
  url: string,
  hints: string | undefined,
  chunkSize: number,
): Promise<RawExtract> {
  const chunks = sliceInChunks(data.services, chunkSize);
  const headerPrompt = buildUserPrompt(
    renderTrimmedText({ ...data, services: [] }, sourceType),
    sourceType,
    url,
    [hints, "Services are extracted separately: return an empty services array."].filter(Boolean).join(" "),
  );
  const slicePrompts = chunks.map((services, index) =>
    buildUserPrompt(
      renderTrimmedText({ ...data, services, images: [], hoursLines: [], staff: [], bio: null }, sourceType),
      sourceType,
      url,
      [hints, `This is part ${index + 1} of ${chunks.length} of the catalogue: extract every service listed, nothing else (salon fields may stay empty).`]
        .filter(Boolean)
        .join(" "),
    ),
  );
  const withRetry = (prompt: string) => callExtraction(client, prompt).catch(() => callExtraction(client, prompt));
  const [header, ...slices] = await Promise.all([headerPrompt, ...slicePrompts].map(withRetry));
  return mergeChunkedExtracts(header, slices);
}

/**
 * Deterministic first look at a booking page (no LLM): salon name, service
 * count and a few service names, so a live UI can show progress before the
 * model has finished extracting.
 */
export function previewSalonPage(html: string, sourceType: SourceType) {
  const data = parseSourcePage(html, sourceType);
  return {
    name: data.name,
    serviceCount: data.services.length,
    staffCount: data.staff.length,
    serviceNames: data.services.slice(0, 5).map((service) => service.name),
  };
}

/**
 * Trims the given HTML, sends it to claude-haiku-5-5 with a structured-
 * output schema, and returns the parsed, validated salon data.
 */
export async function extractSalon(
  html: string,
  sourceType: SourceType,
  url: string,
  hints?: ExtractSalonHints,
  options: ExtractSalonOptions = {},
): Promise<SalonExtract> {
  const data = parseSourcePage(html, sourceType);
  // An explicit client timeout is required: without it the SDK refuses any
  // non-streaming request whose max_tokens implies a >10min worst case
  // ((3600*max_tokens)/128000 > 600s, i.e. max_tokens > ~21K). Haiku actually
  // returns 32K tokens in ~1-2min, so a 10min ceiling is ample headroom.
  const client = new Anthropic({ timeout: 600_000 });

  const chunkSize = options.chunkSize;
  const output =
    chunkSize && chunkSize > 0 && data.services.length > chunkSize
      ? await extractChunked(client, data, sourceType, url, hints, chunkSize)
      : await callExtraction(client, buildUserPrompt(renderTrimmedText(data, sourceType), sourceType, url, hints));

  // Reviews come from the page itself, never from the model's output.
  const base = { ...stripPlaceholderSubcategories(output as SalonExtract), reviews: data.reviews };
  // Acuity (calendars JSON) and Booksy (Nuxt payload) staff are parsed
  // deterministically from the page — authoritative over the model.
  const deterministicStaff = (sourceType === "acuity" || sourceType === "booksy") && data.staff.length > 0;
  const parsed = deterministicStaff ? { ...base, staff: data.staff } : base;
  if (sourceType === "planity") return mergePlanityOptions(parsed, html);
  return sourceType === "booksy" ? mergeBooksyDetails(parsed, html) : parsed;
}

/**
 * Attaches the deterministic Planity option graph (options + subcategory page
 * order) onto the Haiku-extracted services, matching by
 * (subcategory_name, service_name). Haiku keeps names verbatim, so an exact
 * normalized match is reliable; services with no match are returned unchanged.
 */
function mergePlanityOptions(parsed: SalonExtract, html: string): SalonExtract {
  const $ = cheerio.load(html);
  const { optionsByService, orderBySubcategory } = extractPlanityOptionGraph($);

  const services: ExtractedService[] = parsed.services.map((service) => {
    const subKey = normKey(service.subcategory_name);
    const options = optionsByService.get(`${subKey}||${normKey(service.service_name)}`);
    const order = orderBySubcategory.get(subKey);
    return {
      ...service,
      ...(options && options.length > 0 ? { options } : {}),
      ...(order != null ? { subcategory_order: order } : {}),
    };
  });

  // Re-derive staff deterministically from the DOM (authoritative over Haiku).
  const staff = extractPlanityCollaborateurs($);

  return { ...parsed, services, staff };
}
