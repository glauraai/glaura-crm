import "server-only";
import type { z } from "zod";
import { getDb } from "@/lib/firebase-admin";
import { adminGatewayFetch } from "@/lib/admin/gateway";
import type { Loaded } from "@/lib/admin/dashboard";
import { aggregateBookings, type BookingsReport } from "./bookings-aggregate";
import type { RawBooking } from "./booking-rules";
import { rangeBounds, type DayRange } from "./dates";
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

export async function loadBookingsReport(range: DayRange): Promise<Loaded<BookingsLoad>> {
  try {
    const { start, end } = rangeBounds(range);
    const snap = await getDb().collection("bookings")
      .where("createdAt", ">=", start).where("createdAt", "<", end)
      .select(...BOOKING_FIELDS).limit(MAX_BOOKING_DOCS + 1).get();
    const truncated = snap.size > MAX_BOOKING_DOCS;
    const docs = snap.docs.slice(0, MAX_BOOKING_DOCS).map((d) => normalise(d.id, d.data()));
    return { ok: true, data: { report: aggregateBookings(docs), truncated } };
  } catch (err) {
    console.error("[admin-rapports] lecture des réservations impossible", err);
    return { ok: false, error: "Impossible de lire les réservations (Firestore indisponible)." };
  }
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

export const loadSalonsPerDay = (): Promise<Loaded<SalonsPerDayReport>> => loadRemote("Activité salons", "adminSalonsPerDay", salonsPerDaySchema);

export const loadProviderMetrics = (query: ProviderQuery): Promise<Loaded<ProviderMetricsReport>> =>
  loadRemote("Rapport prestataires", "adminProviderMetrics", providerMetricsSchema, providerQueryParams(query));

export const loadActivation = (range: DayRange, platform: string, version?: string): Promise<Loaded<ActivationReport>> =>
  loadRemote("Activation app", "adminAppActivationDashboard", activationSchema, {
    from: range.from, to: range.to, ...(platform !== "all" ? { platform } : {}), ...(version ? { appVersion: version } : {}),
  }, 65_000);
