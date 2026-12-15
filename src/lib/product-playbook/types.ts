// Product playbook — what Glaura does, explained for the sales team.
// Content lives in content.ts; prices are never hard-coded there, they come
// from src/lib/pricing/catalog.ts so the two playbooks can't drift apart.

/** Catalog plan codes (src/lib/pricing/catalog.ts) plus paid options. */
export type PlanAvailability = "essentiel_v3" | "salon_solo" | "salon_v3" | "option_laura" | "option_sync";

/** LIVE: shipped and demo-able. BETA: shipped behind a flag or partial — show with care. SOON: not built, never sell it. */
export type FeatureStatus = "LIVE" | "BETA" | "SOON";

export type ProductFeature = {
  id: string;
  name: string;
  /** What it does, in the salon owner's words. */
  what: string;
  /** The pain it removes / why the owner cares. */
  benefit: string;
  /** Where to find it during a demo (pro app screen, client app, …). */
  where: string;
  plans: readonly PlanAvailability[];
  status: FeatureStatus;
  /** Caveat a rep must know before showing it. */
  caveat?: string;
};

export type ProductObjection = {
  q: string;
  a: string;
};

export type ProductModule = {
  id: string;
  num: string;
  title: string;
  /** One-line promise, shown as the module hero. */
  hero: string;
  /** 20-second verbatim pitch a rep can say as is. */
  pitch: string;
  /** Salon situations where this module is the right angle. */
  whenToPitch: readonly string[];
  features: readonly ProductFeature[];
  /** Ordered demo steps on the prepared account. */
  demo: readonly string[];
  objections: readonly ProductObjection[];
  /** Things reps must not promise about this module. */
  dontPromise: readonly string[];
};

export type Differentiator = {
  topic: string;
  glaura: string;
  competitors: string;
};
