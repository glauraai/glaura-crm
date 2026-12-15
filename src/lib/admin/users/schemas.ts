import { z } from "zod";

// Limits mirror goglow-firebase credits/adminGrantCredits.js.
export const MAX_GRANT_EUROS = 100;
export const MIN_REASON_LENGTH = 3;
export const MAX_REASON_LENGTH = 300;

const confirmBox = z.literal("on", { error: "Cochez la case de confirmation." });

export const userIdSchema = z.string().trim().min(1, "Identifiant client manquant.").max(128)
  .refine((v) => !/[/\\]/.test(v) && v !== "." && v !== "..", "Identifiant client invalide.");

/** "12,5" / "12.50" -> 12.5 (max 2 decimals), anything else -> NaN. */
export function parseEuros(raw: string): number {
  const s = raw.trim().replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : Number.NaN;
}

const euros = z.string().transform(parseEuros).pipe(
  z.number({ error: "Montant invalide." })
    .gt(0, "Le montant doit être supérieur à 0 €.")
    .max(MAX_GRANT_EUROS, `Le montant ne peut pas dépasser ${MAX_GRANT_EUROS} €.`),
);

export const grantCreditsSchema = z.object({
  userId: userIdSchema,
  amountEuros: euros,
  reason: z.string().trim().min(MIN_REASON_LENGTH, `Motif requis (${MIN_REASON_LENGTH} caractères minimum).`).max(MAX_REASON_LENGTH, "Motif trop long."),
  // Generated when the page renders: a double submit of the same form reuses it, so the backend credits once.
  idempotencyKey: z.string().trim().min(8, "Clé d’idempotence invalide.").max(200),
});

export const refundBookingSchema = z.object({
  userId: userIdSchema,
  bookingId: z.string().trim().min(1, "Réservation manquante.").max(200).refine((v) => !/[/\\]/.test(v), "Réservation invalide."),
  confirm: confirmBox,
});

export const deleteUserSchema = z.object({ userId: userIdSchema, confirm: confirmBox });

export const listParamsSchema = z.object({
  q: z.string().trim().max(100).catch(""),
  cursor: z.string().max(400).catch(""),
});
