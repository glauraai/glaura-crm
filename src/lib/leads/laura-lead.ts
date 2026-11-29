// Pure logic behind POST /api/leads/laura.
//
// Extracted from the route so it can be tested without a database or a
// Request: the route stays a thin adapter (auth → parse → derive → persist),
// and everything that decides *what* gets written lives here.

import { z } from "zod";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { attributionFieldShape } from "@/lib/leads/attribution";
import type { $Enums } from "@/generated/prisma/client";

type BookingTool = $Enums.BookingTool;

export const lauraLeadSchema = z.object({
  /** Contact person. Optional: a demo request may carry only a booking link. */
  name: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
  /** Callback number. Optional when a booking link identifies the salon. */
  phone: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
  email: z.string().email().max(190).optional().nullable(),
  /** Handle, @handle or a pasted profile URL — normalized to a bare handle, so
   *  the length cap has to leave room for a URL rather than reject the lead. */
  instagram: z.string().trim().max(500).optional().nullable().transform(normalizeInstagramHandle),
  /** Salon name; falls back to the contact name when the salon skipped it. */
  salon: z.string().trim().max(190).optional().nullable(),
  /** Planity/Treatwell/Booksy/site URL. Optional on the form, so optional here. */
  bookingLink: z.string().trim().max(500).optional().nullable(),
  /** Airtable record id, when the site managed to write there too. Doubles as
   *  the idempotency key so the two systems point at the same lead. */
  airtableRecordId: z.string().trim().max(64).optional().nullable(),
  source: z.string().trim().max(255).optional().nullable(),
  ...attributionFieldShape,
  /** True once the salon has typed the SMS code we sent to `phone`.
   *
   *  The lead itself is recorded either way — a commercial can call back a
   *  number nobody confirmed. What this gates is account creation and the
   *  access email, the only two effects with any blast radius: without it, a
   *  public form could mint Glaura accounts for other people's salons and mail
   *  strangers. Defaults to false so a caller that forgets it gets the safe
   *  behaviour rather than the dangerous one. */
  phoneVerified: z.boolean().optional().default(false),
}).superRefine((lead, ctx) => {
  if (!lead.phone && !lead.bookingLink?.trim()) {
    ctx.addIssue({ code: "custom", path: ["phone"], message: "phone or bookingLink is required" });
  }
});

export type LauraLead = z.infer<typeof lauraLeadSchema>;

/** Maps a booking-page host to its CRM BookingTool. Mirrors the mapping in
 *  /api/self-serve/onboard — keep the two in step. */
export function detectBookingTool(url: string | null | undefined): BookingTool {
  if (!url) return "NONE";
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // Not a parseable URL, but the salon typed *something* — treat it as their
    // own site rather than discarding it.
    return "SITE";
  }
  if (host.includes("planity")) return "PLANITY";
  if (host.includes("treatwell")) return "TREATWELL";
  if (host.includes("booksy")) return "BOOKSY";
  if (host.includes("acuity")) return "ACUITY";
  if (host.includes("fresha")) return "FRESHA";
  return "SITE";
}

/** Stable key for a booking URL: host without www, path without trailing
 *  slash, no scheme/query/hash. Unparseable input is trimmed and lowercased. */
function normalizeBookingLink(link: string): string {
  const raw = link.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!url.hostname.includes(".")) throw new Error("not a host");
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return raw.toLowerCase();
  }
}

/** Idempotency key. The Airtable record id when we have one, so the two
 *  systems point at the same lead; otherwise the phone, else the booking URL. */
export function externalRefFor(
  lead: Pick<LauraLead, "airtableRecordId" | "phone" | "bookingLink">,
): string {
  if (lead.airtableRecordId) return `laura_lead:${lead.airtableRecordId}`;
  if (lead.phone) return `laura_lead_phone:${lead.phone.replace(/\s+/g, "")}`;
  return `laura_lead_url:${normalizeBookingLink(lead.bookingLink ?? "")}`;
}

/** The salon's own name when given, else the contact's, else the booking host. */
export function salonNameFor(lead: Pick<LauraLead, "salon" | "name" | "bookingLink">): string {
  const named = lead.salon?.trim() || lead.name;
  if (named) return named;
  try {
    const host = new URL(lead.bookingLink ?? "").hostname.replace(/^www\./i, "");
    if (host) return host;
  } catch {
    // fall through
  }
  return "Lead Laura";
}

/** Which website form the lead came from, shown on the salon card. */
export function sourceLabelFor(lead: Pick<LauraLead, "source">): string {
  const source = lead.source?.trim() ?? "";
  if (source === "laura_essai") return "laura_essai";
  if (source === "pro-signup") return "Page /pro/creer-ma-page";
  if (source === "compte-en-24h") return "Page /compte-en-24h";
  if (source.startsWith("pro-callback:")) return `Rappel ${source.slice("pro-callback:".length) || "/pro"}`;
  return "Page /laura";
}

/** What a commercial reads before calling back. */
export function notesFor(
  lead: Pick<LauraLead, "source" | "utmSource" | "utmMedium" | "utmCampaign">,
): string {
  const utm = [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean);
  const page = sourceLabelFor(lead).replace(/^(Page|Rappel) /, "");
  return [
    lead.source?.trim() === "laura_essai"
      ? "Demande d'essai Laura depuis /laura."
      : `Demande de rappel depuis ${page}.`,
    lead.source ? `Source : ${lead.source}` : null,
    utm.length ? `UTM : ${utm.join(" / ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

// Re-exported so the route and its tests keep importing the check from here,
// while every service-to-service endpoint shares one implementation.
export { isBearerAuthorized } from "@/lib/bearer-auth";
