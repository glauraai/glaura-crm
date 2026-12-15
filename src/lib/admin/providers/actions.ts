"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireAdmin } from "@/lib/access";
import { logAdminAction } from "../audit";
import { invalidateAdmin, TAGS } from "../cache";
import { requestStripeOfferLink } from "@/lib/pricing/offer-link";
import type { BillingCadence } from "@/generated/prisma/enums";
import type { ActionState } from "./action-state";
import { changeProviderEmail, createPasswordResetLink, setBillingExempt, updateProviderProfile } from "./accounts";
import { getProviderProfile, loadEmployeeAccesses, type EmployeeAccessResult } from "./detail";
import {
  activateProvider, cancelPlanChange, cancelSubscription, deleteProvider, duplicateProvider, manageEmployeeAccess,
  schedulePlanChange, setUserPassword,
} from "./gateway-calls";
import {
  activateSchema, billingExemptSchema, cancelPlanChangeSchema, cancelSubscriptionSchema, changeEmailSchema,
  deleteProviderSchema, duplicateSchema, editProfileSchema, employeeAccessSchema, offerLinkSchema, resetLinkSchema,
  providerIdSchema, schedulePlanSchema, setPasswordSchema,
} from "./schemas";

type Done = { ok: true; message: string; secret?: string; redirectTo?: string } | { ok: false; error: string };
type Spec<T> = {
  action: string;
  /** Audit payload. Built explicitly from non-sensitive fields: never pass passwords, links or tokens. */
  payload: (d: T) => Record<string, unknown>;
  run: (d: T) => Promise<Done>;
};

const detailPath = (uid: string) => `/admin/prestataires/${uid}`;
const fail = (error: string): Done => ({ ok: false, error });
const stripeMode = async (uid: string) => {
  const v = (await getProviderProfile(uid))?.stripeSubscriptionIsLive;
  return typeof v === "boolean" ? v : null;
};

/**
 * Shared pipeline: admin check -> zod validation -> run -> audit (success AND
 * failure) -> revalidate. Every exported action is a thin wrapper around it.
 */
async function execute<S extends z.ZodType<{ providerId: string }>>(fd: FormData, schema: S, spec: Spec<z.output<S>>): Promise<ActionState> {
  const user = await requireAdmin();
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: spec.action, targetType: "provider" };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? "Données invalides.";
    const rawId = fd.get("providerId");
    await logAdminAction({ ...actor, targetId: typeof rawId === "string" ? rawId : null, ok: false, error: `validation: ${error}` });
    return { ok: false, message: error };
  }
  const data = parsed.data;
  let done: Done;
  try {
    done = await spec.run(data);
  } catch (err) {
    console.error(`[admin-providers] ${spec.action}`, data.providerId, err);
    done = fail("Erreur inattendue, l’opération a peut-être échoué. Consultez les journaux.");
  }
  await logAdminAction({ ...actor, targetId: data.providerId, payload: spec.payload(data), ok: done.ok, error: done.ok ? null : done.error });
  if (!done.ok) return { ok: false, message: done.error };
  invalidateAdmin([TAGS.providers, TAGS.counts, TAGS.subscriptions]);
  revalidatePath("/admin/prestataires");
  revalidatePath(detailPath(data.providerId));
  revalidatePath("/admin");
  if (done.redirectTo) redirect(done.redirectTo);
  return { ok: true, message: done.message, secret: done.secret };
}

const fromCall = (r: { ok: true } | { ok: false; error: string }, message: string): Done => (r.ok ? { ok: true, message } : fail(r.error));

export async function editProviderProfile(_prev: ActionState, fd: FormData) {
  return execute(fd, editProfileSchema, {
    action: "provider.edit_profile",
    payload: ({ name, companyName, phone, countryCode, address }) => ({ name, companyName, phone, countryCode, address }),
    run: async ({ providerId, ...fields }) => {
      const r = await updateProviderProfile(providerId, fields);
      return r.ok ? { ok: true, message: "Profil mis à jour (la position sur la carte n’est pas recalculée)." } : fail(r.error);
    },
  });
}

export async function changeProviderEmailAction(_prev: ActionState, fd: FormData) {
  return execute(fd, changeEmailSchema, {
    action: "provider.change_email",
    payload: ({ email }) => ({ newEmail: email }),
    run: async ({ providerId, email }) => {
      const r = await changeProviderEmail(providerId, email);
      return r.ok ? { ok: true, message: "Adresse email mise à jour." } : fail(r.error);
    },
  });
}

export async function generateResetLink(_prev: ActionState, fd: FormData) {
  return execute(fd, resetLinkSchema, {
    action: "provider.password_reset_link",
    payload: () => ({}),
    run: async ({ providerId }) => {
      const r = await createPasswordResetLink(providerId);
      return r.ok ? { ok: true, message: `Lien de réinitialisation pour ${r.data.email}. Il ne sera plus affiché.`, secret: r.data.link } : fail(r.error);
    },
  });
}

export async function setProviderPassword(_prev: ActionState, fd: FormData) {
  return execute(fd, setPasswordSchema, {
    action: "provider.set_password",
    payload: () => ({}),
    run: async ({ providerId, newPassword }) => {
      if (!(await getProviderProfile(providerId))) return fail("Prestataire introuvable.");
      return fromCall(await setUserPassword({ providerId, newPassword }), "Mot de passe défini, sessions existantes révoquées.");
    },
  });
}

export async function manageEmployeeAccessAction(_prev: ActionState, fd: FormData) {
  return execute(fd, employeeAccessSchema, {
    action: "provider.employee_access",
    payload: (d) => ({ operation: d.action, ...("accessId" in d ? { accessId: d.accessId } : {}), ...("email" in d ? { email: d.email } : {}), passwordChanged: "password" in d && Boolean(d.password) }),
    run: async (d) => fromCall(await manageEmployeeAccess(d), "Accès employé mis à jour."),
  });
}

/** Read-only lazy load for the employee-access dialog (a gateway call, so not done while rendering the list). */
export async function loadEmployeeAccessAction(providerId: string): Promise<EmployeeAccessResult> {
  await requireAdmin();
  const parsed = providerIdSchema.safeParse(providerId);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Identifiant prestataire invalide." };
  try {
    return await loadEmployeeAccesses(parsed.data);
  } catch (err) {
    console.error("[admin-providers] load_employee_access", parsed.data, err);
    return { ok: false, error: "Impossible de charger les accès employés." };
  }
}

export async function setProviderActive(_prev: ActionState, fd: FormData) {
  return execute(fd, activateSchema, {
    action: "provider.set_active",
    payload: ({ enable }) => ({ enable }),
    run: async ({ providerId, enable }) => {
      const r = await activateProvider({ providerId, enable });
      if (!r.ok) return fail(r.error);
      if (!enable) return { ok: true, message: "Prestataire désactivé." };
      const { activated, emailSent, emailSkippedReason } = r.data;
      if (activated && emailSent) return { ok: true, message: "Prestataire activé, email de connexion envoyé." };
      if (activated) return { ok: true, message: `Prestataire activé, email de connexion non envoyé (${emailSkippedReason ?? "raison inconnue"}).` };
      return { ok: true, message: "Prestataire activé." };
    },
  });
}

export async function duplicateProviderAction(_prev: ActionState, fd: FormData) {
  return execute(fd, duplicateSchema, {
    action: "provider.duplicate",
    payload: ({ email, name, businessName, duplicateAgents }) => ({ email, name, businessName, duplicateAgents }),
    run: async (d) => {
      const r = await duplicateProvider(d);
      if (!r.ok) return fail(r.error);
      const newUid = r.data.data?.newUid;
      return newUid ? { ok: true, message: "Profil dupliqué.", redirectTo: detailPath(newUid) } : { ok: true, message: "Profil dupliqué (identifiant du nouveau compte non renvoyé)." };
    },
  });
}

export async function deleteProviderAction(_prev: ActionState, fd: FormData) {
  return execute(fd, deleteProviderSchema, {
    action: "provider.delete",
    payload: () => ({}),
    run: async ({ providerId, confirmName }) => {
      const profile = await getProviderProfile(providerId);
      if (!profile) return fail("Prestataire introuvable.");
      const expected = String(profile.companyName ?? "").trim();
      if (!expected || confirmName.trim() !== expected) return fail("Le nom saisi ne correspond pas au nom du salon.");
      const r = await deleteProvider({ providerId });
      return r.ok ? { ok: true, message: "Prestataire supprimé.", redirectTo: "/admin/prestataires" } : fail(r.error);
    },
  });
}

export async function setBillingExemptAction(_prev: ActionState, fd: FormData) {
  return execute(fd, billingExemptSchema, {
    action: "provider.billing_exempt",
    payload: ({ value }) => ({ billingExempt: value }),
    run: async ({ providerId, value }) => {
      const r = await setBillingExempt(providerId, value);
      return r.ok ? { ok: true, message: value ? "Prestataire exempté de facturation." : "Exemption retirée." } : fail(r.error);
    },
  });
}

export async function cancelSubscriptionAction(_prev: ActionState, fd: FormData) {
  return execute(fd, cancelSubscriptionSchema, {
    action: "provider.cancel_subscription",
    payload: () => ({ immediate: false }),
    run: async ({ providerId }) =>
      fromCall(await cancelSubscription({ providerId, isStripeLive: await stripeMode(providerId) }), "L’abonnement s’arrêtera à la fin de la période en cours."),
  });
}

export async function schedulePlanChangeAction(_prev: ActionState, fd: FormData) {
  return execute(fd, schedulePlanSchema, {
    action: "provider.schedule_plan_change",
    payload: ({ planCode }) => ({ planCode }),
    run: async ({ providerId, planCode }) =>
      fromCall(await schedulePlanChange({ providerId, planCode, isStripeLive: await stripeMode(providerId) }), "Changement de formule programmé au prochain renouvellement."),
  });
}

export async function cancelPlanChangeAction(_prev: ActionState, fd: FormData) {
  return execute(fd, cancelPlanChangeSchema, {
    action: "provider.cancel_plan_change",
    payload: () => ({}),
    run: async ({ providerId }) => fromCall(await cancelPlanChange({ providerId, isStripeLive: await stripeMode(providerId) }), "Changement programmé annulé."),
  });
}

export async function createOfferLinkAction(_prev: ActionState, fd: FormData) {
  return execute(fd, offerLinkSchema, {
    action: "provider.offer_link",
    payload: ({ planCode, cadence, lauraChannels, discountPercent }) => ({ planCode, cadence, lauraChannels, discountPercent }),
    run: async (d) => {
      if (!(await getProviderProfile(d.providerId))) return fail("Prestataire introuvable.");
      const r = await requestStripeOfferLink({
        providerId: d.providerId,
        planCode: d.planCode,
        cadence: d.cadence as BillingCadence,
        lauraChannels: d.lauraChannels === "none" ? null : d.lauraChannels,
        discountPercent: d.discountPercent,
      });
      return r.ok ? { ok: true, message: "Lien de paiement Stripe généré.", secret: r.url } : fail(r.error);
    },
  });
}
