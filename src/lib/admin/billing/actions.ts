"use server";

import { revalidatePath } from "next/cache";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin } from "@/lib/access";
import { getDb } from "@/lib/firebase-admin";
import { logAdminAction } from "../audit";
import { invalidateAdmin, TAGS } from "../cache";
import type { ActionState } from "../providers/action-state";
import { loadCommissionConfig } from "./data";
import { buildCommissionDoc, COMMISSION_COLLECTION, commissionFormSchema, diffRates, RATE_KEYS, readCommissionRates, type CommissionRates } from "./commission";

/** Updates the live commission rates (`commission/settings`). Admin only; audited on success and failure. */
export async function saveCommissionRates(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: "billing.commission_rates", targetType: "commission" };
  const parsed = commissionFormSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? "Données invalides.";
    await logAdminAction({ ...actor, targetId: null, ok: false, error: `validation: ${error}` });
    return { ok: false, message: error };
  }
  const after = Object.fromEntries(RATE_KEYS.map((k) => [k, parsed.data[k]])) as CommissionRates;
  let targetId: string | null = null;
  let payload: Record<string, unknown> | undefined;
  try {
    const cfg = await loadCommissionConfig();
    targetId = cfg.docId;
    const before = readCommissionRates(cfg.data);
    payload = { before, after, changed: diffRates(before, after) };
    await getDb().collection(COMMISSION_COLLECTION).doc(cfg.docId).set({ ...buildCommissionDoc(after), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  } catch (err) {
    console.error("[admin-facturation] commission_rates", err);
    const error = "Erreur inattendue, les taux n’ont peut-être pas été enregistrés. Consultez les journaux.";
    await logAdminAction({ ...actor, targetId, payload, ok: false, error });
    return { ok: false, message: error };
  }
  await logAdminAction({ ...actor, targetId, payload, ok: true });
  invalidateAdmin([TAGS.commission]);
  revalidatePath("/admin/facturation");
  return { ok: true, message: "Taux de commission enregistrés (appliqués aux nouvelles réservations, cache du calcul : environ 1 minute)." };
}
