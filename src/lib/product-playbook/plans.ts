import { GLAURA_PLANS, LAURA_OPTIONS, SYNC_OPTION_CENTS, formatEurCents } from "@/lib/pricing/catalog";
import type { PlanAvailability, ProductFeature, ProductModule } from "./types";

export type PlanColumn = {
  key: PlanAvailability;
  label: string;
  price: string;
};

const CORE_PLAN_KEYS = ["essentiel_v3", "salon_solo", "salon_v3"] as const;

function cheapestLauraCents(): number {
  const paid = LAURA_OPTIONS.map((o) => o.monthlyHtCents).filter((c) => c > 0);
  return paid.length ? Math.min(...paid) : 0;
}

/** Columns of the plan matrix, priced from the live catalog (never hard-coded). */
export function planColumns(): PlanColumn[] {
  const core = CORE_PLAN_KEYS.map((code) => {
    const plan = GLAURA_PLANS.find((p) => p.code === code);
    if (!plan) throw new Error(`Plan ${code} missing from pricing catalog`);
    return { key: code, label: plan.name, price: `${formatEurCents(plan.monthlyHtCents)} HT/mois` };
  });
  return [
    ...core,
    { key: "option_laura", label: "Option Laura IA", price: `dès ${formatEurCents(cheapestLauraCents())} HT/mois` },
    { key: "option_sync", label: "Option synchro Planity / Treatwell", price: `${formatEurCents(SYNC_OPTION_CENTS)} HT/mois` },
  ];
}

/** Label shown on a feature badge, e.g. "Salon solo + Salon équipe". */
export function planLabel(plans: readonly PlanAvailability[]): string {
  const cols = planColumns();
  const allCore = CORE_PLAN_KEYS.every((k) => plans.includes(k));
  if (allCore) return "Toutes les offres";
  return cols.filter((c) => plans.includes(c.key)).map((c) => c.label).join(" + ") || "À vérifier";
}

export function allFeatures(modules: readonly ProductModule[]): ProductFeature[] {
  return modules.flatMap((m) => m.features);
}
