// Port of FirestoreServices._aggregateReportBookings + the summary maths of daily_bookings_report.dart.
import {
  bookingSourceOf, categoryOf, collapseLauraDmHolds, isExcludedTestProvider, isLauraDmBooking, originBucketOf, shouldExcludeReportBooking,
  statusOf, VALIDATED_STATUSES, type BookingCategory, type BookingSource, type LauraStats, type OriginBucket, type RawBooking,
} from "./booking-rules";

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const text = (v: unknown, fallback = ""): string => (typeof v === "string" && v !== "" ? v : fallback);

export function parseAmount(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = Number.parseFloat(String(v ?? ""));
  return Number.isNaN(n) ? 0 : n;
}

const isValidated = (b: RawBooking) => VALIDATED_STATUSES.includes(statusOf(b));

function servicePriceOf(b: RawBooking): number {
  const direct = parseAmount(b.servicePrice ?? b.service_price);
  if (direct > 0) return direct;
  if (Array.isArray(b.services)) {
    let total = 0;
    for (const s of b.services) {
      const r = asRecord(s);
      if (r) total += parseAmount(r.servicePrice ?? r.service_price ?? r.price ?? r.amount);
    }
    if (total > 0) return total;
  }
  return parseAmount(b.amount);
}

/** Money Stripe actually charged: validated booking with a payment intent AND a confirmed payment. */
export function platformCollected(b: RawBooking): number {
  if (!isValidated(b) || b.paymentIntentId == null || b.paymentConfirmedAt == null) return 0;
  const cents = b.paymentAmountCents ?? b.stripeChargeAmountCents;
  if (cents != null) return parseAmount(cents) / 100;
  const type = String(b.paymentType ?? b.payment_type ?? "").trim().toLowerCase();
  if (type === "deposit") return parseAmount(b.depositAmount ?? b.deposit_amount);
  if (type === "full") return servicePriceOf(b);
  return 0;
}

export type BookingRow = {
  id: string; service: string; source: BookingSource; customer: string; email: string; phone: string;
  amount: number; status: number; createdAtMs: number | null;
};
export type ProviderBlock = {
  id: string; name: string; email: string;
  counts: Record<BookingCategory, number> & { total: number };
  revenue: number;
  /** Validated bookings only, as Flutter lists them. */
  validated: BookingRow[];
};
export type BookingsReport = {
  totalBookings: number;
  revenue: number;
  platformCollected: number;
  providerCount: number;
  avgPerProvider: number;
  categories: Record<BookingCategory, number>;
  origins: Record<OriginBucket, number>;
  sources: Partial<Record<BookingSource, number>>;
  laura: LauraStats;
  providers: ProviderBlock[];
};

function toRow(b: RawBooking): BookingRow {
  const user = asRecord(b.userInfo);
  const first = Array.isArray(b.services) ? asRecord(b.services[0]) : null;
  return {
    id: b.id,
    service: text(first?.serviceName, "N/A"),
    source: bookingSourceOf(b),
    customer: text(user?.name, "N/A"),
    email: text(user?.email, "N/A"),
    phone: text(user?.phone, text(user?.phoneNumber, "N/A")),
    amount: parseAmount(b.amount),
    status: statusOf(b),
    createdAtMs: typeof b.createdAt === "number" ? b.createdAt : null,
  };
}

export function aggregateBookings(docs: RawBooking[]): BookingsReport {
  const byProvider = new Map<string, { info: { name: string; email: string }; bookings: RawBooking[] }>();
  const lauraDocs: RawBooking[] = [];
  let total = 0;

  for (const b of docs) {
    if (isExcludedTestProvider(b)) continue;
    // Laura stats are collected before the report exclusion so genuinely pending IG-DM bookings survive.
    if (isLauraDmBooking(b)) lauraDocs.push(b);
    if (shouldExcludeReportBooking(b)) continue;
    const providerId = String(b.service_provider_id ?? "");
    if (providerId === "") continue;
    let entry = byProvider.get(providerId);
    if (!entry) {
      const info = asRecord(b.serviceProviderInfo);
      entry = { info: { name: text(info?.name, "Inconnu"), email: text(info?.email) }, bookings: [] };
      byProvider.set(providerId, entry);
    }
    entry.bookings.push(b);
    total++;
  }

  const categories: Record<BookingCategory, number> = { validated: 0, pending: 0, cancelled: 0 };
  const origins: Record<OriginBucket, number> = { app: 0, appManual: 0, website: 0, panelManual: 0, other: 0 };
  const sources: Partial<Record<BookingSource, number>> = {};
  let revenue = 0;
  let collected = 0;

  const providers: ProviderBlock[] = [...byProvider].map(([id, { info, bookings }]) => {
    const counts = { total: bookings.length, validated: 0, pending: 0, cancelled: 0 };
    let providerRevenue = 0;
    const validated: BookingRow[] = [];
    for (const b of bookings) {
      const category = categoryOf(statusOf(b));
      counts[category]++;
      categories[category]++;
      origins[originBucketOf(b)]++;
      const source = bookingSourceOf(b);
      sources[source] = (sources[source] ?? 0) + 1;
      if (category === "validated") {
        providerRevenue += parseAmount(b.amount);
        collected += platformCollected(b);
        validated.push(toRow(b));
      }
    }
    revenue += providerRevenue;
    validated.sort((a, c) => (c.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
    return { id, name: info.name, email: info.email, counts, revenue: providerRevenue, validated };
  });
  // Ranked by validated bookings, the real performance signal.
  providers.sort((a, c) => c.counts.validated - a.counts.validated || a.name.localeCompare(c.name, "fr"));

  return {
    totalBookings: total, revenue, platformCollected: collected, providerCount: providers.length,
    avgPerProvider: providers.length ? total / providers.length : 0,
    categories, origins, sources, laura: collapseLauraDmHolds(lauraDocs), providers,
  };
}
