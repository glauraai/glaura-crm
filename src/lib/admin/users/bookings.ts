// Pure booking helpers for the customer detail page (merge/dedupe, display, refundability).
import { toMillis } from "../providers/list-logic";

export type BookingDoc = { id: string; data: Record<string, unknown> };

export type BookingRow = {
  id: string;
  providerId: string;
  providerName: string;
  serviceName: string;
  bookingTimeMs: number | null;
  amountEuros: number;
  status: number | null;
  paymentStatus: string;
  statusLabel: string;
  refunded: boolean;
  refund: RefundCheck;
};

export type RefundCheck =
  | { refundable: true; /** Cents the backend will refund; null when it is computed server-side (balance payments). */ amountCents: number | null }
  | { refundable: false };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const cents = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0; };
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Merges the `user_id` and `userInfo.id` query results (legacy vs current field),
 * dedupes by document id and sorts newest first, like the Flutter admin.
 */
export function mergeBookings(...groups: BookingDoc[][]): BookingDoc[] {
  const byId = new Map<string, BookingDoc>();
  for (const g of groups) for (const b of g) if (!byId.has(b.id)) byId.set(b.id, b);
  return [...byId.values()].sort((a, b) => (toMillis(b.data.booking_time) ?? 0) - (toMillis(a.data.booking_time) ?? 0));
}

/** True when the booking belongs to `userId` through any of the three fields the apps have written. */
export function bookingBelongsTo(d: Record<string, unknown>, userId: string): boolean {
  return d.user_id === userId || d.userId === userId || rec(d.userInfo).id === userId;
}

// Status codes mirror JobStatusCodes in the mobile app (same table as the Flutter admin).
const STATUS_LABELS: Record<number, string> = {
  0: "En attente", 1: "En cours", 2: "Annulée par le client", 3: "Annulée par le salon", 4: "Confirmée", 5: "Terminée",
  6: "Annulée", 7: "Avis laissé", 8: "Terminée", 9: "Demande reçue", 12: "Incomplète", 13: "Absence",
};

export function hasRefundIds(d: Record<string, unknown>): boolean {
  return Array.isArray(d.refundIds) && d.refundIds.length > 0;
}

export function statusLabel(d: Record<string, unknown>): string {
  if (hasRefundIds(d)) return "Remboursée";
  const status = num(d.status);
  return status === null ? "Inconnu" : (STATUS_LABELS[status] ?? "Inconnu");
}

// goglow-firebase bookings/adminRefundBooking.js: cancelled by customer (2) / provider (3),
// already refunded (6), payment never completed (12).
const NON_REFUNDABLE_STATUSES = new Set([2, 3, 6, 12]);

function paymentIntentId(d: Record<string, unknown>): string {
  if (str(d.paymentIntentId)) return str(d.paymentIntentId);
  const ids = Array.isArray(d.transaction_uid) ? d.transaction_uid : [];
  return (ids.find((v) => typeof v === "string" && v.startsWith("pi_")) as string | undefined) ?? "";
}

/** Port of capturedAmountCents (product-upsell/domain.js). */
export function capturedAmountCents(d: Record<string, unknown>): number {
  const productRefunded = (Array.isArray(d.products) ? d.products : []).reduce<number>((sum, l) => sum + cents(rec(l).stripeRefundedCents), 0);
  if (Number.isInteger(d.paymentAmountCents) && (d.paymentAmountCents as number) >= 0) return Math.max(0, (d.paymentAmountCents as number) - productRefunded);
  const type = (str(d.paymentType) || str(d.payment_type)).toLowerCase();
  const serviceCents = type === "full" ? Math.round(Number(d.amount || 0) * 100) : Math.max(Math.round(Number(d.depositAmount || 0) * 100), cents(d.adjustedDepositCents));
  return Math.max(0, serviceCents + cents(d.productsTotalCents) - cents(d.giftCardRedemptionAmountCents) - productRefunded);
}

/**
 * Same gates as the adminRefundBooking handler, so we only offer the button when
 * the backend would accept it: status not in {2,3,6,12}, a Stripe PaymentIntent,
 * captureStatus "captured" and a non-zero captured amount. Bookings with balance
 * payments get their amount computed server-side (splitCapturedCents), so it is
 * reported as null rather than guessed. The server re-checks everything anyway.
 */
export function checkRefund(d: Record<string, unknown>): RefundCheck {
  const status = Number(d.status);
  if (NON_REFUNDABLE_STATUSES.has(status)) return { refundable: false };
  if (str(d.paymentStatus) === "refunded") return { refundable: false };
  if (!paymentIntentId(d) || d.captureStatus !== "captured") return { refundable: false };
  if (Array.isArray(d.balancePayments) && d.balancePayments.length > 0) return { refundable: true, amountCents: null };
  const amountCents = capturedAmountCents(d);
  return amountCents > 0 ? { refundable: true, amountCents } : { refundable: false };
}

export function toBookingRow({ id, data: d }: BookingDoc): BookingRow {
  const provider = rec(d.serviceProviderInfo);
  const firstService = rec(Array.isArray(d.services) ? d.services[0] : undefined);
  return {
    id,
    providerId: str(d.service_provider_id) || str(provider.id),
    providerName: str(provider.name),
    serviceName: str(firstService.serviceName) || str(rec(d.serviceInfo).service_name) || "—",
    bookingTimeMs: toMillis(d.booking_time),
    amountEuros: num(d.amount) ?? 0,
    status: num(d.status),
    paymentStatus: str(d.paymentStatus),
    statusLabel: statusLabel(d),
    refunded: hasRefundIds(d),
    refund: checkRefund(d),
  };
}

export const formatEuros = (v: number) => `${v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
