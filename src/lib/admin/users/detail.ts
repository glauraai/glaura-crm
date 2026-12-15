import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { toMillis } from "../providers/list-logic";
import { mergeBookings, toBookingRow, type BookingDoc, type BookingRow } from "./bookings";

const BOOKINGS_PER_FIELD = 500;
const CREDIT_TX_LIMIT = 100;

const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Raw profile, or null when the doc is missing or is not a customer. A customer
 * soft-deleted by the Flutter admin has userRole 2 + initialUserRole 0, so both are accepted.
 */
export async function getCustomerProfile(uid: string): Promise<Record<string, unknown> | null> {
  const d = (await getDb().collection("userProfile").doc(uid).get()).data();
  if (!d) return null;
  return Number(d.userRole) === 0 || Number(d.initialUserRole) === 0 ? d : null;
}

/** Bookings by `user_id` and `userInfo.id` (legacy and current fields), merged and deduped. */
export async function loadUserBookings(uid: string): Promise<{ rows: BookingRow[]; truncated: boolean }> {
  const col = getDb().collection("bookings");
  const [a, b] = await Promise.all([
    col.where("user_id", "==", uid).limit(BOOKINGS_PER_FIELD).get(),
    col.where("userInfo.id", "==", uid).limit(BOOKINGS_PER_FIELD).get(),
  ]);
  const toDocs = (snap: typeof a): BookingDoc[] => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  return { rows: mergeBookings(toDocs(a), toDocs(b)).map(toBookingRow), truncated: a.size >= BOOKINGS_PER_FIELD || b.size >= BOOKINGS_PER_FIELD };
}

export type CreditEntry = { id: string; title: string; subtitle: string; euroDelta: number; createdAtMs: number | null };

/** Latest credit movements. No orderBy (would need a composite index): capped, then sorted in memory. */
async function loadCreditHistory(uid: string): Promise<{ items: CreditEntry[]; truncated: boolean }> {
  const snap = await getDb().collection("creditTransactions").where("userId", "==", uid).limit(CREDIT_TX_LIMIT).get();
  const items = snap.docs.map((d) => {
    const t = d.data();
    return { id: d.id, title: s(t.title) || s(t.type), subtitle: s(t.subtitle), euroDelta: n(t.euroDelta) ?? 0, createdAtMs: toMillis(t.createdAt) };
  }).sort((x, y) => (y.createdAtMs ?? 0) - (x.createdAtMs ?? 0));
  return { items, truncated: snap.size >= CREDIT_TX_LIMIT };
}

export async function loadUserDetail(uid: string) {
  const d = await getCustomerProfile(uid);
  if (!d) return null;
  const [bookings, credit] = await Promise.all([loadUserBookings(uid), loadCreditHistory(uid)]);
  return {
    uid,
    deleted: d.isDeleted === true,
    name: s(d.name),
    email: s(d.email),
    phone: [s(d.countryCode), s(d.phone)].filter(Boolean).join(" "),
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
    creditEuros: n(d.creditEuroBalance),
    creditPoints: n(d.creditPointsBalance),
    bookings,
    credit,
  };
}
