import "server-only";
import type { z } from "zod";
import { getDb } from "@/lib/firebase-admin";
import { adminGatewayFetch } from "@/lib/admin/gateway";
import { bookingDayPolicy, cachedLoaded, reportPolicy, type CachedLoaded, type CacheOpts, type Loaded } from "@/lib/admin/cache";
import { aggregateBookings, type BookingsReport } from "./bookings-aggregate";
import type { RawBooking } from "./booking-rules";
import { addDays, parisMidnight, type DayRange } from "./dates";
import { providerQueryParams, type ProviderQuery } from "./provider-metrics-logic";
import { activationSchema, providerMetricsSchema, salonsPerDaySchema, type ActivationReport, type ProviderMetricsReport, type SalonsPerDayReport } from "./remote-schemas";

const LONG_TIMEOUT_MS = 100_000; // the Flutter client waits up to 125 s on these Firestore-heavy endpoints
export const MAX_BOOKING_DOCS = 20_000;

/** Fields read from `bookings`: everything the report logic touches, nothing else (field mask). */
export const BOOKING_FIELDS = [
  "createdAt", "status", "isBlocked", "amount", "services", "transaction_uid", "service_provider_id", "serviceProviderInfo",
  "bookingOrigin", "instagramDm", "rwgToken", "acquisition", "acquisitionChannel", "bookingAcquisitionSource", "marketingClickId", "utmCampaign",
  "userInfo", "paymentIntentId", "paymentConfirmedAt", "paymentAmountCents", "stripeChargeAmountCents", "paymentType", "payment_type",
  "depositAmount", "deposit_amount", "servicePrice", "service_price",
] as const;

/** Firestore Timestamp (or anything with toMillis) -> epoch ms; other values are kept as they are. */
function normalise(id: string, data: Record<string, unknown>): RawBooking {
  const createdAt = data.createdAt as { toMillis?: () => number } | undefined;
  return { ...data, id, createdAt: typeof createdAt?.toMillis === "function" ? createdAt.toMillis() : data.createdAt };
}

export type BookingsLoad = { report: BookingsReport; truncated: boolean };

/** One Paris day of field-masked, serialised booking rows: the unit of the bookings cache (port of Flutter's booking_day_cache). */
export type BookingDay = { rows: RawBooking[]; overflow: boolean };

export async function fetchBookingDay(day: string): Promise<Loaded<BookingDay>> {
  try {
    const snap = await getDb().collection("bookings")
      .where("createdAt", ">=", parisMidnight(day)).where("createdAt", "<", parisMidnight(addDays(day, 1)))
      .select(...BOOKING_FIELDS).limit(MAX_BOOKING_DOCS + 1).get();
    return { ok: true, data: { rows: snap.docs.slice(0, MAX_BOOKING_DOCS).map((d) => normalise(d.id, d.data())), overflow: snap.size > MAX_BOOKING_DOCS } };
  } catch (err) {
    console.error("[admin-rapports] lecture des réservations impossible", err);
    return { ok: false, error: "Impossible de lire les réservations (Firestore indisponible)." };
  }
}

/** Inclusive list of Paris days of the range, oldest first. */
export function daysOfRange(range: DayRange): string[] {
  const days: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Union of per-day cached entries: past days live 30 days, today 1 hour. `fetchedAt` is the oldest entry. */
export async function loadBookingsReport(range: DayRange, now: Date = new Date()): Promise<CachedLoaded<BookingsLoad>> {
  const results = await Promise.all(daysOfRange(range).map((day) => {
    const { cls, ...policy } = bookingDayPolicy(day, now);
    return cachedLoaded(() => fetchBookingDay(day), ["bookings-day", day, cls], policy);
  }));
  const failed = results.find((r) => !r.ok);
  if (failed && !failed.ok) return failed;
  const days = results.flatMap((r) => (r.ok ? [r] : []));
  const rows = days.flatMap((r) => r.data.rows);
  const truncated = days.some((r) => r.data.overflow) || rows.length > MAX_BOOKING_DOCS;
  return { ok: true, data: { report: aggregateBookings(rows.slice(0, MAX_BOOKING_DOCS)), truncated }, fetchedAt: Math.min(...days.map((r) => r.fetchedAt)) };
}

async function loadRemote<S extends z.ZodType>(label: string, path: string, schema: S, query?: Record<string, string>, timeoutMs = LONG_TIMEOUT_MS): Promise<Loaded<z.infer<S>>> {
  const res = await adminGatewayFetch<unknown>(path, { query, timeoutMs });
  if (!res.ok) {
    const friendly: Record<number, string> = {
      400: "Période invalide pour ce rapport.", 413: "Cette période contient trop de réservations : choisissez une plage plus courte.",
      404: "Ce rapport n’est pas encore disponible sur le serveur.",
    };
    return { ok: false, error: `${label} : ${(res.status && friendly[res.status]) || res.error}` };
  }
  const parsed = schema.safeParse(res.data);
  if (!parsed.success) {
    console.error(`[admin-rapports] réponse inattendue de ${path}`, parsed.error.issues.slice(0, 3));
    return { ok: false, error: `${label} : réponse du serveur illisible.` };
  }
  return { ok: true, data: parsed.data };
}

const remote = <T,>(opts: CacheOpts & { cls: string }, key: string[], run: () => Promise<Loaded<T>>) =>
  cachedLoaded(run, ["report", ...key, opts.cls], opts);

export const loadSalonsPerDay = (now: Date = new Date()): Promise<CachedLoaded<SalonsPerDayReport>> =>
  remote(reportPolicy(null, now), ["salons"], () => loadRemote("Activité salons", "adminSalonsPerDay", salonsPerDaySchema));

/** All-time has no fixed end and keeps growing, so it only gets the short TTL. */
export const loadProviderMetrics = (query: ProviderQuery, now: Date = new Date()): Promise<CachedLoaded<ProviderMetricsReport>> => {
  const params = providerQueryParams(query);
  return remote(reportPolicy(query.allTime ? null : query.to, now), ["providers", JSON.stringify(params)], () => loadRemote("Rapport prestataires", "adminProviderMetrics", providerMetricsSchema, params));
};

export const loadActivation = (range: DayRange, platform: string, version?: string, now: Date = new Date()): Promise<CachedLoaded<ActivationReport>> => {
  const params = { from: range.from, to: range.to, ...(platform !== "all" ? { platform } : {}), ...(version ? { appVersion: version } : {}) };
  return remote(reportPolicy(range.to, now), ["activation", JSON.stringify(params)], () => loadRemote("Activation app", "adminAppActivationDashboard", activationSchema, params, 65_000));
};
