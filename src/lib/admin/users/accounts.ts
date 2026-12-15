import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getDb } from "@/lib/firebase-admin";

export type Outcome = { ok: true } | { ok: false; error: string };

/**
 * Soft-deletes a customer: `isDeleted`, `deletedAt`, `updated_at` ONLY.
 *
 * The Flutter admin (FirestoreServices.deleteUser) additionally rewrites
 * `userRole` to 2 and `initialUserRole` to the old role. That turns the customer
 * into a service-provider profile for every consumer that trusts `userRole`
 * (caisse/http.js, activateSalonHelpers, ... all gate providers on userRole == 2)
 * and only "worked" because customer queries filter on userRole == 0. The
 * backend's provider delete (accounts/adminDeleteServiceProvider.js) is the
 * reference soft-delete: it sets isDeleted/deletedAt/updated_at and never
 * changes a role away from the account's own. We therefore keep userRole and
 * hide deleted customers through the isDeleted flag (see isListableCustomer).
 * Firebase Auth is left untouched, as in Flutter.
 */
export async function softDeleteCustomer(uid: string): Promise<Outcome> {
  const db = getDb();
  const ref = db.collection("userProfile").doc(uid);
  return db.runTransaction(async (tx): Promise<Outcome> => {
    const d = (await tx.get(ref)).data();
    if (!d || (Number(d.userRole) !== 0 && Number(d.initialUserRole) !== 0)) return { ok: false, error: "Client introuvable." };
    if (d.isDeleted === true) return { ok: false, error: "Ce client est déjà supprimé." };
    tx.update(ref, { isDeleted: true, deletedAt: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
    return { ok: true };
  });
}

/** Raw booking doc (the caller checks ownership with bookingBelongsTo). */
export async function getCustomerBooking(bookingId: string): Promise<Record<string, unknown> | null> {
  return (await getDb().collection("bookings").doc(bookingId).get()).data() ?? null;
}
