import { z } from "zod";
import { GLAURA_PLANS, STRIPE_LAURA_CHANNEL_CODES } from "@/lib/pricing/catalog";

// Limits mirror goglow-firebase (adminSetUserPassword / adminManageEmployeePortalAccess).
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 4096;

export const providerIdSchema = z.string().trim().min(1, "Identifiant prestataire manquant.").max(128)
  .refine((v) => !/[/\\]/.test(v) && v !== "." && v !== "..", "Identifiant prestataire invalide.");

const confirmBox = z.literal("on", { error: "Cochez la case de confirmation." });
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());
const boolString = z.enum(["true", "false"]).transform((v) => v === "true");
const text = (label: string, max: number) => z.string().trim().min(1, `${label} requis.`).max(max, `${label} trop long.`);
const optText = (max: number) => z.string().trim().max(max).default("");
const phone = z.string().trim().regex(/^[0-9 +().-]{0,20}$/, "Téléphone invalide.").default("");
const countryCode = z.string().trim().regex(/^\+\d{1,4}$/, "Indicatif invalide (ex. +33).").default("+33");
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse email invalide." }));
const password = z.string().min(MIN_PASSWORD_LENGTH, `Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`).max(MAX_PASSWORD_LENGTH, "Mot de passe trop long.");
const accessId = z.string().trim().min(1, "Accès manquant.").max(200);

export const editProfileSchema = z.object({
  providerId: providerIdSchema,
  name: text("Nom", 100),
  companyName: text("Nom du salon", 120),
  phone,
  countryCode,
  address: optText(300),
});

export const changeEmailSchema = z.object({ providerId: providerIdSchema, email: emailSchema });
export const resetLinkSchema = z.object({ providerId: providerIdSchema });
export const setPasswordSchema = z.object({ providerId: providerIdSchema, newPassword: password, confirm: confirmBox });

export const employeeAccessSchema = z.discriminatedUnion("action", [
  z.object({ providerId: providerIdSchema, action: z.literal("create"), email: emailSchema, password }),
  z.object({
    providerId: providerIdSchema, action: z.literal("update"), accessId, email: emailSchema,
    password: z.string().max(MAX_PASSWORD_LENGTH).default("")
      .refine((v) => v === "" || v.length >= MIN_PASSWORD_LENGTH, `Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`),
  }),
  z.object({ providerId: providerIdSchema, action: z.literal("delete"), accessId, confirm: confirmBox }),
]);

export const activateSchema = z.object({ providerId: providerIdSchema, enable: boolString, confirm: z.string().optional() })
  .refine((d) => d.enable || d.confirm === "on", { message: "Cochez la case de confirmation.", path: ["confirm"] });

export const duplicateSchema = z.object({
  providerId: providerIdSchema,
  email: emailSchema,
  password,
  name: text("Nom", 100),
  businessName: text("Nom du salon", 120),
  phone,
  countryCode,
  address: optText(300),
  duplicateAgents: checkbox,
});

export const deleteProviderSchema = z.object({ providerId: providerIdSchema, confirmName: z.string().trim().min(1, "Saisissez le nom du salon pour confirmer.") });
export const billingExemptSchema = z.object({ providerId: providerIdSchema, value: boolString });
export const cancelSubscriptionSchema = z.object({ providerId: providerIdSchema, confirm: confirmBox });
export const cancelPlanChangeSchema = z.object({ providerId: providerIdSchema });

// ── Plan codes accepted by POST /stripeBilling/admin-schedule-plan-change ──
// Derived from the current Pro V3 catalogue (goglow-firebase billing/proV3Catalog.js
// PLANS, non-retired) as mapped in src/lib/pricing/catalog.ts, plus the cadence
// suffixes understood by resolveBillingPlan. The legacy Flutter list (basic/pro/
// reservation/...) is intentionally not offered.
const CADENCES = [
  { suffix: "", label: "mensuel" },
  { suffix: "_annual_3x", label: "annuel 3×" },
  { suffix: "_annual_1x", label: "annuel 1×" },
] as const;

export const SCHEDULABLE_PLANS: ReadonlyArray<{ code: string; label: string }> = GLAURA_PLANS.flatMap((p) =>
  p.stripeV3Code ? CADENCES.map((c) => ({ code: `${p.stripeV3Code}${c.suffix}`, label: `${p.name} — ${c.label}` })) : []);

export const schedulePlanSchema = z.object({
  providerId: providerIdSchema,
  planCode: z.string().refine((c) => SCHEDULABLE_PLANS.some((p) => p.code === c), "Formule inconnue."),
});

export const offerLinkSchema = z.object({
  providerId: providerIdSchema,
  planCode: z.string().refine((c) => GLAURA_PLANS.some((p) => p.code === c && p.stripeV3Code), "Formule inconnue."),
  cadence: z.enum(["MONTHLY", "ANNUAL_3X", "ANNUAL_1X"]),
  lauraChannels: z.enum(["none", ...STRIPE_LAURA_CHANNEL_CODES]).default("none"),
  discountPercent: z.coerce.number().min(0).max(90).default(0),
});
