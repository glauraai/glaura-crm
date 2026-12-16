import { GLAURA_PLANS } from "./catalog";

/**
 * Monthly marketing allowances and overage rates, per establishment.
 * Source of truth: glaura-onboarding glaura-analytics/app/marketing/retail_meter.py
 * (V2_LIMITS and RATES), which quotes, reserves and settles marketing sends.
 * V3 plans map to the V2 meters: salon_solo → solo_v2, salon_v3 → salon_v2.
 * Keep in sync when the billing code changes.
 */
export type MarketingAllowance = {
  planCode: (typeof GLAURA_PLANS)[number]["code"];
  emails: number;
  smsSegments: number;
  whatsapp: number;
};

export const MARKETING_ALLOWANCES: readonly MarketingAllowance[] = [
  { planCode: "essentiel_v3", emails: 0, smsSegments: 0, whatsapp: 0 },
  { planCode: "salon_solo", emails: 500, smsSegments: 25, whatsapp: 25 },
  { planCode: "salon_v3", emails: 1000, smsSegments: 100, whatsapp: 100 },
];

/** Overage per delivered unit, HT, in EUR micros (1 € = 1 000 000). SMS is per segment (160 characters). */
export const MARKETING_OVERAGE_HT_MICROS = { sms: 70_000 } as const;

/** Prepaid marketing wallet top-up bounds (card payment in the pro app). */
export const WALLET_TOPUP_MIN_CENTS = 2000;
export const WALLET_TOPUP_MAX_CENTS = 100_000;

export function formatEurMicros(micros: number): string {
  return `${(micros / 1_000_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} €`;
}

function planName(code: string): string {
  return GLAURA_PLANS.find((p) => p.code === code)?.name ?? code;
}

/** Facts injected into the MENTOR prompts so quota / overage questions get a real answer. */
export function marketingAllowancePromptContext(): string {
  const lines = MARKETING_ALLOWANCES.map((a) =>
    a.emails + a.smsSegments + a.whatsapp === 0
      ? `- ${planName(a.planCode)} : aucun envoi marketing inclus (pas de campagnes ni de flows).`
      : `- ${planName(a.planCode)} : ${a.emails} e-mails, ${a.smsSegments} SMS et ${a.whatsapp} WhatsApp marketing par mois.`,
  );
  return [
    "Envois marketing inclus (par établissement et par mois, campagnes + flows confondus, remis à zéro chaque mois, pas de report) :",
    ...lines,
    "- Les rappels et confirmations de rendez-vous ne sont PAS décomptés de ces quotas.",
    `- Au-delà du quota, rien n'est bloqué si le salon a du solde : chaque SMS supplémentaire coûte ${formatEurMicros(MARKETING_OVERAGE_HT_MICROS.sms)} HT (par SMS de 160 caractères), débité d'un portefeuille prépayé.`,
    `- Portefeuille : rechargé par carte dans l'app pro (Marketing → Consommation), de ${WALLET_TOPUP_MIN_CENTS / 100} € à ${WALLET_TOPUP_MAX_CENTS / 100} € par recharge. Sans solde, les envois payants s'arrêtent : pas de facture surprise.`,
    "- Il n'existe pas de pack SMS ni de quota sur mesure. Pour plus d'envois inclus : passer de Salon solo à Salon équipe (25 → 100 SMS), sinon recharger le portefeuille.",
    "- L'app affiche le coût estimé de chaque campagne avant l'envoi.",
  ].join("\n");
}
