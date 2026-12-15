// Port of goglow-admin lib/featurs/reports: booking_report_filter.dart, booking_source.dart,
// laura_dm_hold_stats.dart and the test-provider exclusion in firestoreServices.dart.

/** A `bookings` document, normalised by the loader (`createdAt` -> epoch ms) plus its id. */
export type RawBooking = Record<string, unknown> & { id: string };

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

// Test accounts excluded from every report (ids are canonical, emails cover legacy bookings without an id).
export const EXCLUDED_TEST_PROVIDER_IDS: ReadonlySet<string> = new Set([
  "TgQhaW2D3JPPgO8sYD5oioScLUG2", "qwRMx5KsakeGrktsSS7TQ8fiDOn1", "dJ830PUIXOTmDRbCFCAGtsU2fQk1",
]);
export const EXCLUDED_TEST_EMAILS: ReadonlySet<string> = new Set(["ahmaddev@gmail.com", "1ahmaddev@gmail.com", "ms5754513@gmail.com"]);

export function isExcludedTestProvider(b: RawBooking): boolean {
  if (EXCLUDED_TEST_PROVIDER_IDS.has(str(b.service_provider_id).trim())) return true;
  return EXCLUDED_TEST_EMAILS.has(str(asRecord(b.serviceProviderInfo)?.email).trim().toLowerCase());
}

/** Excludes blocked agenda time and abandoned/pending checkouts. */
export function shouldExcludeReportBooking(b: RawBooking): boolean {
  const status = b.status === undefined || b.status === null ? undefined : String(b.status);
  if (status === "0" || status === "12" || b.isBlocked === true) return true;

  // Agenda blocks that lost their transaction marker: empty placeholder service lines.
  const services = b.services;
  if (b.amount === 0 && Array.isArray(services) && services.length > 0 && services.every((s) => {
    const r = asRecord(s);
    return r !== null && str(r.serviceId).trim() === "" && str(r.serviceName).trim() === "" && r.servicePrice === 0;
  })) return true;

  const markers = Array.isArray(b.transaction_uid) ? b.transaction_uid : [b.transaction_uid];
  return markers.some((m) => {
    const v = str(m);
    return v.startsWith("block_") || v.toUpperCase().startsWith("PENDING_");
  });
}

// ---- Status categories (canonical JobStatusCodes) ----
export const VALIDATED_STATUSES: readonly number[] = [4, 5, 8];
export const CANCELLED_STATUSES: readonly number[] = [2, 3, 6];
export type BookingCategory = "validated" | "pending" | "cancelled";

export function statusOf(b: RawBooking): number {
  const raw = b.status;
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  const n = Number.parseInt(str(raw), 10);
  return Number.isNaN(n) || String(n) !== str(raw).trim() ? -1 : n;
}

export function categoryOf(status: number): BookingCategory {
  if (VALIDATED_STATUSES.includes(status)) return "validated";
  if (CANCELLED_STATUSES.includes(status)) return "cancelled";
  return "pending";
}

const STATUS_LABELS: Record<number, string> = {
  0: "En attente", 1: "En cours", 2: "Annulée (client)", 3: "Annulée (salon)", 4: "Réservée", 5: "Terminée", 6: "Annulée",
  7: "Évaluée", 8: "Terminée", 9: "Demande reçue", 12: "Incomplète",
};
export const statusLabel = (status: number): string => STATUS_LABELS[status] ?? "Inconnu";

// ---- Booking source ----
export type SourceGroup = "Glaura" | "Salon" | "";
export type BookingSource =
  | "app" | "google" | "marketplace" | "glauraCampaign" | "concierge"
  | "ownWebsite" | "instagram" | "facebook" | "tiktok" | "salonCampaign" | "laura" | "lauraWhatsapp" | "manual" | "other";

export const SOURCE_INFO: Record<BookingSource, { group: SourceGroup; label: string }> = {
  app: { group: "Glaura", label: "App" },
  google: { group: "Glaura", label: "Google" },
  marketplace: { group: "Glaura", label: "Marketplace" },
  glauraCampaign: { group: "Glaura", label: "Campagne" },
  concierge: { group: "Glaura", label: "Concierge" },
  ownWebsite: { group: "Salon", label: "Site" },
  instagram: { group: "Salon", label: "Instagram" },
  facebook: { group: "Salon", label: "Facebook" },
  tiktok: { group: "Salon", label: "TikTok" },
  salonCampaign: { group: "Salon", label: "Campagne" },
  laura: { group: "Salon", label: "Insta DM" },
  lauraWhatsapp: { group: "Salon", label: "WhatsApp DM" },
  manual: { group: "Salon", label: "Manuel" },
  other: { group: "", label: "Inconnue" },
};

export const sourceFullLabel = (s: BookingSource): string => {
  const { group, label } = SOURCE_INFO[s];
  return group ? `${group} · ${label}` : label;
};

const CLICK_ID = /^[A-Za-z0-9_-]{16,128}$/;
// Manual sends use the salon campaign's Firestore id (20 chars); engine campaigns use fixed names.
const SALON_CAMPAIGN_ID = /^[A-Za-z0-9]{20}$/;

function hasGoogleMapsToken(b: RawBooking, acquisition: Record<string, unknown> | null): boolean {
  if (typeof b.rwgToken === "string" && b.rwgToken !== "") return true;
  const landing = acquisition?.landingSearch;
  return typeof landing === "string" && /[?&]rwg_token=/.test(landing);
}

function websiteSource(b: RawBooking): BookingSource {
  const acquisition = asRecord(b.acquisition);
  if (hasGoogleMapsToken(b, acquisition)) return "google";
  const channel = b.acquisitionChannel ?? acquisition?.channel;
  switch (channel) {
    case "google": return "google";
    case "glaura_campaign": return "glauraCampaign";
    case "salon_campaign": return "salonCampaign";
    case "instagram": return "instagram";
    case "facebook": return "facebook";
    case "tiktok": return "tiktok";
  }
  // Before the channel tag existed: a tracked campaign click names the owner through its campaign value.
  if (typeof b.marketingClickId === "string" && CLICK_ID.test(b.marketingClickId)) {
    const campaign = b.utmCampaign ?? acquisition?.utmCampaign;
    return typeof campaign === "string" && SALON_CAMPAIGN_ID.test(campaign) ? "salonCampaign" : "glauraCampaign";
  }
  // Verified attribution (paid) wins; the first-touch cookie covers unpaid bookings.
  const touch = b.bookingAcquisitionSource ?? acquisition?.touch;
  return touch === "provider" ? "ownWebsite" : "marketplace";
}

export function bookingSourceOf(b: RawBooking): BookingSource {
  const origin = b.bookingOrigin;
  if (origin === "whatsapp_dm") return "lauraWhatsapp";
  if (b.instagramDm !== undefined && b.instagramDm !== null || origin === "instagram_dm") return "laura";
  switch (origin) {
    case undefined: case null: case "app": return "app"; // legacy mobile clients send no bookingOrigin
    case "appManual": case "panelManual": return "manual";
    case "concierge": return "concierge";
    case "website": return websiteSource(b);
    default: return "other";
  }
}

/** Summary-card buckets (Flutter `_countByOrigin`): raw `bookingOrigin` only, so null origin falls in "Autre". */
export type OriginBucket = "app" | "appManual" | "website" | "panelManual" | "other";
export function originBucketOf(b: RawBooking): OriginBucket {
  const origin = str(b.bookingOrigin);
  return origin === "app" || origin === "appManual" || origin === "website" || origin === "panelManual" ? origin : "other";
}

// ---- Laura (Instagram DM) hold collapsing ----
export type LauraStats = { total: number; pending: number; validated: number; cancelled: number };
export const isLauraDmBooking = (b: RawBooking): boolean => str(b.bookingOrigin) === "instagram_dm";

function createdMillis(b: RawBooking): number | null {
  const raw = b.createdAt;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

function threadKey(b: RawBooking): string | null {
  const threadId = str(asRecord(b.instagramDm)?.threadId);
  return threadId === "" ? null : `${str(b.service_provider_id)}|${threadId}`;
}

// Bookings sharing provider + thread + date + time are one customer/slot attempt (Laura re-issues a pay link every 30 min).
// Missing identifying fields => the booking is its own hold.
function holdKey(b: RawBooking, index: number): string {
  const dm = asRecord(b.instagramDm);
  const [threadId, date, time] = [str(dm?.threadId), str(dm?.date), str(dm?.time)];
  if (threadId && date && time) return `${str(b.service_provider_id)}|${threadId}|${date}|${time}`;
  return `solo:${str(b.id) || index}`;
}

const PRIORITY: Record<BookingCategory, number> = { validated: 2, cancelled: 1, pending: 0 };

/**
 * Each hold counts once: validated beats cancelled beats pending. A pending hold that the customer abandoned
 * for a booking paid LATER in the same conversation is superseded and dropped from every count.
 */
export function collapseLauraDmHolds(bookings: RawBooking[]): LauraStats {
  const categories = new Map<string, BookingCategory>();
  const latestMs = new Map<string, number | null>();
  const holdThread = new Map<string, string | null>();
  const threadValidatedMs = new Map<string, number>();

  bookings.forEach((b, i) => {
    const key = holdKey(b, i);
    const category = categoryOf(statusOf(b));
    const existing = categories.get(key);
    categories.set(key, existing === undefined || PRIORITY[category] > PRIORITY[existing] ? category : existing);

    const ms = createdMillis(b);
    const thread = threadKey(b);
    holdThread.set(key, thread);
    // One unreadable createdAt makes the hold ineligible: over-reporting a pending hold beats hiding a loss.
    if (!latestMs.has(key)) latestMs.set(key, ms);
    else if (ms === null || latestMs.get(key) === null) latestMs.set(key, null);
    else if (ms > (latestMs.get(key) as number)) latestMs.set(key, ms);

    if (category === "validated" && thread !== null && ms !== null) {
      const best = threadValidatedMs.get(thread);
      if (best === undefined || ms > best) threadValidatedMs.set(thread, ms);
    }
  });

  const stats: LauraStats = { total: 0, pending: 0, validated: 0, cancelled: 0 };
  for (const [key, category] of categories) {
    if (category === "pending") {
      const thread = holdThread.get(key);
      const latest = latestMs.get(key);
      const validated = thread ? threadValidatedMs.get(thread) : undefined;
      if (thread && latest !== null && latest !== undefined && validated !== undefined && validated > latest) continue;
    }
    stats.total++;
    stats[category]++;
  }
  return stats;
}
