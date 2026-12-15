// Commission settings (`commission/settings`): parsing, validation, write shape and diff. Pure, unit-tested.
//
// Compatibility contract with goglow-firebase `payments/commissionCalculator.js`
// (extractPlanOriginRateSettings / normalizeRateValue):
//  - a stored value > 1 is a percentage (15 -> 15%), a value <= 1 is a FRACTION (1 -> 100%, 0.5 -> 50%).
//    We therefore always write percentages and refuse inputs in (0, 1], which would be misread.
//  - the free "provider/salon attributed" rate is read from `plan_origin_rates.free.provider_attributed_rate`
//    / `free_provider_attributed_rate`. The Flutter admin writes `panel_manual_rate` instead, which the
//    backend never reads. We write both so the value is effective AND Flutter-readable.
import { z } from "zod";

export const COMMISSION_COLLECTION = "commission";
export const COMMISSION_DOC_ID = "settings";
export const COMMISSION_SCHEMA_VERSION = 2;

export const RATE_KEYS = ["freeDefault", "freeSalonAttributed", "noActiveSubscription", "paidApp", "paidAppManual", "paidDefault"] as const;
export type RateKey = (typeof RATE_KEYS)[number];
export type CommissionRates = Record<RateKey, number>;

/** Backend fallbacks (FREE_COMMISSION / PAID_COMMISSION in goglow-firebase billing/featureEntitlements.js), in %. */
export const BACKEND_DEFAULT_RATES: CommissionRates = {
  freeDefault: 15, freeSalonAttributed: 5, noActiveSubscription: 15, paidApp: 10, paidAppManual: 2, paidDefault: 10,
};

export const RATE_LABELS: Record<RateKey, { group: string; title: string; hint: string }> = {
  freeDefault: { group: "Formule gratuite", title: "Réservations clientes", hint: "Site, app et réservations manuelles via l’app (hors réservations saisies par le salon)." },
  freeSalonAttributed: { group: "Formule gratuite", title: "Clients apportés par le salon", hint: "Réservations attribuées au salon (provider_attributed_rate)." },
  noActiveSubscription: { group: "Sans abonnement actif", title: "Toutes les réservations", hint: "Plan inconnu, abonnement absent, annulé ou inactif." },
  paidApp: { group: "Formules payantes (Basic / Pro)", title: "Réservations app", hint: "bookingOrigin = app." },
  paidAppManual: { group: "Formules payantes (Basic / Pro)", title: "Réservations app manuelles", hint: "bookingOrigin = appManual." },
  paidDefault: { group: "Formules payantes (Basic / Pro)", title: "Autres origines", hint: "Site web et réservations saisies depuis le portail." },
};

export const MIN_NONZERO_RATE = 1; // percentage points; see compatibility note above

/** "12,5" / "12.5" -> number. Returns an error message instead of throwing. */
export function parseRate(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.trim().replace(",", ".") : "";
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return { ok: false, error: "Nombre attendu (jusqu’à 2 décimales)." };
  const value = Number(text);
  if (value > 100) return { ok: false, error: "Le taux doit être compris entre 0 et 100 %." };
  if (value > 0 && value <= 1) return { ok: false, error: "Entre 0 et 1 %, la valeur serait lue comme une fraction par le calcul des commissions. Utilisez 0 ou plus de 1 %." };
  return { ok: true, value };
}

const rateField = (label: string) =>
  z.string().transform((raw, ctx) => {
    const r = parseRate(raw);
    if (!r.ok) { ctx.addIssue({ code: "custom", message: `${label} : ${r.error}` }); return z.NEVER; }
    return r.value;
  });

export const commissionFormSchema = z.object({
  freeDefault: rateField("Gratuit, réservations clientes"),
  freeSalonAttributed: rateField("Gratuit, clients du salon"),
  noActiveSubscription: rateField("Sans abonnement"),
  paidApp: rateField("Payant, app"),
  paidAppManual: rateField("Payant, app manuel"),
  paidDefault: rateField("Payant, autres origines"),
  confirm: z.literal("on", { error: "Cochez la case de confirmation : ces taux s’appliquent aux nouvelles réservations." }),
});

/** Same normalisation as the backend's normalizeRateValue, returned in percent. */
export function readRatePercent(value: unknown, fallbackPercent: number): number {
  const n = typeof value === "string" && value.trim() === "" ? Number.NaN : Number(value);
  if (value == null || !Number.isFinite(n) || n < 0) return fallbackPercent;
  return Math.round((n > 1 ? n : n * 100) * 100) / 100;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const firstDefined = (...v: unknown[]) => v.find((x) => x !== undefined && x !== null);

/** Current effective rates from the stored doc, resolved with the backend's key precedence. */
export function readCommissionRates(data: Record<string, unknown> | null | undefined): CommissionRates {
  const d = data ?? {};
  const nested = obj(firstDefined(d.plan_origin_rates, d.planOriginRates));
  const free = obj(firstDefined(nested.free, nested.freePlan));
  const paid = obj(firstDefined(nested.paid, nested.paidPlan));
  const none = obj(firstDefined(nested.no_active_subscription, nested.noActiveSubscription, nested.unknown, nested.noPlan));
  const D = BACKEND_DEFAULT_RATES;
  return {
    freeDefault: readRatePercent(firstDefined(free.default_rate, free.defaultRate, free.default, d.free_plan_rate, d.freePlanRate), D.freeDefault),
    freeSalonAttributed: readRatePercent(firstDefined(free.provider_attributed_rate, free.providerAttributedRate, free.providerAttributed, d.free_provider_attributed_rate, d.freeProviderAttributedRate), D.freeSalonAttributed),
    noActiveSubscription: readRatePercent(firstDefined(none.default_rate, none.defaultRate, none.default, d.no_active_subscription_rate, d.noActiveSubscriptionRate, d.unknown_plan_rate, d.unknownPlanRate), D.noActiveSubscription),
    paidApp: readRatePercent(firstDefined(paid.app_rate, paid.appRate, paid.app, d.paid_plan_app_rate, d.paidPlanAppRate), D.paidApp),
    paidAppManual: readRatePercent(firstDefined(paid.app_manual_rate, paid.appManualRate, paid.appManual, d.paid_plan_app_manual_rate, d.paidPlanAppManualRate), D.paidAppManual),
    paidDefault: readRatePercent(firstDefined(paid.default_rate, paid.defaultRate, paid.default, d.paid_plan_default_rate, d.paidPlanDefaultRate), D.paidDefault),
  };
}

/**
 * Fields written with `set(..., { merge: true })`, mirroring the Flutter admin (nested
 * `plan_origin_rates` + flat legacy fields + schema version 2), plus the backend-read
 * provider_attributed keys. `updatedAt` (server timestamp) is added by the caller.
 */
export function buildCommissionDoc(r: CommissionRates) {
  return {
    plan_origin_rates: {
      free: { default_rate: r.freeDefault, panel_manual_rate: r.freeSalonAttributed, provider_attributed_rate: r.freeSalonAttributed },
      paid: { app_rate: r.paidApp, app_manual_rate: r.paidAppManual, default_rate: r.paidDefault },
      no_active_subscription: { default_rate: r.noActiveSubscription },
    },
    free_plan_rate: r.freeDefault,
    free_panel_manual_rate: r.freeSalonAttributed,
    free_provider_attributed_rate: r.freeSalonAttributed,
    paid_plan_app_rate: r.paidApp,
    paid_plan_app_manual_rate: r.paidAppManual,
    paid_plan_default_rate: r.paidDefault,
    no_active_subscription_rate: r.noActiveSubscription,
    commissionRateSchemaVersion: COMMISSION_SCHEMA_VERSION,
  };
}

export function diffRates(before: CommissionRates, after: CommissionRates): Array<{ key: RateKey; before: number; after: number }> {
  return RATE_KEYS.filter((k) => before[k] !== after[k]).map((key) => ({ key, before: before[key], after: after[key] }));
}
