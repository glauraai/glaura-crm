// Shared vocabulary for the fit score ("score d'adéquation") that ranks salons and
// prospects. The score itself lives in fit-score.ts; this file only holds the
// labels, ordering and thresholds that pages, scripts and queries share.

export const FIT_PRIORITIES = ["A", "B", "C", "A_QUALIFIER", "CHAINE", "HORS_CIBLE", "EXCLU"] as const;
export type FitPriority = (typeof FIT_PRIORITIES)[number];

// Priorities a commercial can work. Everything else is routed elsewhere
// (founders for chains, nobody for hors cible, onboarding for clients).
export const WORKABLE_PRIORITIES: readonly FitPriority[] = ["A", "B", "A_QUALIFIER", "C"];

// Priorities a commercial may claim from the shared pool: the best accounts only.
export const CLAIMABLE_PRIORITIES: readonly FitPriority[] = ["A", "B"];

// Lower rank = worked first.
export const FIT_PRIORITY_RANK: Record<FitPriority, number> = {
  A: 0,
  B: 1,
  A_QUALIFIER: 2,
  C: 3,
  CHAINE: 4,
  HORS_CIBLE: 5,
  EXCLU: 6,
};

export const FIT_PRIORITY_LABEL: Record<FitPriority, string> = {
  A: "Priorité A",
  B: "Priorité B",
  C: "Priorité C",
  A_QUALIFIER: "À qualifier",
  CHAINE: "Chaîne",
  HORS_CIBLE: "Hors cible",
  EXCLU: "Déjà client",
};

// Thresholds on the 0–100 fit score. Calibrated against the salons signed so far
// (see fit-score.ts header); revisit once a month of focus-list data exists.
export const FIT_THRESHOLD_A = 62;
export const FIT_THRESHOLD_B = 50;

export function isFitPriority(value: unknown): value is FitPriority {
  return typeof value === "string" && (FIT_PRIORITIES as readonly string[]).includes(value);
}

export function fitPriorityRank(value: string | null | undefined): number {
  return isFitPriority(value) ? FIT_PRIORITY_RANK[value] : FIT_PRIORITIES.length;
}

// Sort comparator: priority first, then score descending, unscored last.
export function compareByFit(
  a: { gtmPriority?: string | null; gtmScore?: number | null },
  b: { gtmPriority?: string | null; gtmScore?: number | null },
): number {
  const byRank = fitPriorityRank(a.gtmPriority) - fitPriorityRank(b.gtmPriority);
  if (byRank !== 0) return byRank;
  return (b.gtmScore ?? -1) - (a.gtmScore ?? -1);
}
