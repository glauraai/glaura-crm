"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireAdmin } from "@/lib/access";
import { logAdminAction } from "../audit";
import { invalidateAdmin, TAGS, type AdminTag } from "../cache";
import type { ActionState } from "../providers/action-state";
import { bookingBelongsTo, checkRefund, formatEuros } from "./bookings";
import { getCustomerBooking, softDeleteCustomer } from "./accounts";
import { grantCredits, refundBooking } from "./gateway-calls";
import { deleteUserSchema, grantCreditsSchema, refundBookingSchema } from "./schemas";

type Done = { ok: true; message: string; redirectTo?: string } | { ok: false; error: string };
type Spec<T> = {
  action: string;
  /** Audit payload, built explicitly from non-sensitive fields. */
  payload: (d: T) => Record<string, unknown>;
  /** Extra cache tags to clear on success, on top of the users list and dashboard counts. */
  invalidates?: readonly AdminTag[];
  run: (d: T) => Promise<Done>;
};

const detailPath = (uid: string) => `/admin/utilisateurs/${uid}`;
const fail = (error: string): Done => ({ ok: false, error });

/** Shared pipeline: admin check -> zod validation -> run -> audit (success AND failure) -> revalidate. */
async function execute<S extends z.ZodType<{ userId: string }>>(fd: FormData, schema: S, spec: Spec<z.output<S>>): Promise<ActionState> {
  const user = await requireAdmin();
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: spec.action, targetType: "customer" };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? "Données invalides.";
    const rawId = fd.get("userId");
    await logAdminAction({ ...actor, targetId: typeof rawId === "string" ? rawId : null, ok: false, error: `validation: ${error}` });
    return { ok: false, message: error };
  }
  const data = parsed.data;
  let done: Done;
  try {
    done = await spec.run(data);
  } catch (err) {
    console.error(`[admin-utilisateurs] ${spec.action}`, data.userId, err);
    done = fail("Erreur inattendue, l’opération a peut-être échoué. Consultez les journaux.");
  }
  await logAdminAction({ ...actor, targetId: data.userId, payload: spec.payload(data), ok: done.ok, error: done.ok ? null : done.error });
  if (!done.ok) return { ok: false, message: done.error };
  invalidateAdmin([TAGS.users, TAGS.counts, ...(spec.invalidates ?? [])]);
  revalidatePath("/admin/utilisateurs");
  revalidatePath(detailPath(data.userId));
  revalidatePath("/admin");
  if (done.redirectTo) redirect(done.redirectTo);
  return { ok: true, message: done.message };
}

export async function grantCreditsAction(_prev: ActionState, fd: FormData) {
  return execute(fd, grantCreditsSchema, {
    action: "customer.grant_credits",
    payload: ({ amountEuros, reason, idempotencyKey }) => ({ amountEuros, reason, idempotencyKey }),
    run: async (d) => {
      const r = await grantCredits(d);
      if (!r.ok) return fail(r.error);
      const balance = typeof r.data.newBalanceEuros === "number" ? ` Nouveau solde : ${formatEuros(r.data.newBalanceEuros)}.` : "";
      return { ok: true, message: r.data.alreadyGranted ? `Ce crédit avait déjà été accordé (aucun doublon créé).${balance}` : `Crédit de ${formatEuros(d.amountEuros)} accordé.${balance}` };
    },
  });
}

export async function refundBookingAction(_prev: ActionState, fd: FormData) {
  return execute(fd, refundBookingSchema, {
    action: "customer.refund_booking",
    // A refund changes a booking whose day may be any past day: clear every cached bookings day.
    invalidates: [TAGS.bookings],
    payload: ({ bookingId }) => ({ bookingId }),
    run: async ({ userId, bookingId }) => {
      const booking = await getCustomerBooking(bookingId);
      if (!booking || !bookingBelongsTo(booking, userId)) return fail("Réservation introuvable pour ce client.");
      if (!checkRefund(booking).refundable) return fail("Cette réservation n’est pas remboursable (annulée, déjà remboursée ou sans paiement capturé).");
      const r = await refundBooking({ bookingId });
      if (!r.ok) return fail(r.error);
      const refunded = typeof r.data.amountRefundedCents === "number" ? ` ${formatEuros(r.data.amountRefundedCents / 100)} remboursés.` : "";
      const email = r.data.emailSent === false ? " Pas d’email envoyé au client (aucun email au dossier) : le prévenir manuellement." : " Le client a reçu un email de remboursement.";
      return { ok: true, message: `Réservation remboursée.${refunded}${email}` };
    },
  });
}

export async function deleteCustomerAction(_prev: ActionState, fd: FormData) {
  return execute(fd, deleteUserSchema, {
    action: "customer.delete",
    payload: () => ({ soft: true }),
    run: async ({ userId }) => {
      const r = await softDeleteCustomer(userId);
      return r.ok ? { ok: true, message: "Client supprimé.", redirectTo: "/admin/utilisateurs" } : fail(r.error);
    },
  });
}
