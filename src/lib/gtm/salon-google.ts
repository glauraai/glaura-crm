// Google Business Profile inputs for scoring a salon. Prefer the linked prospect's
// data (directory sweep); fall back to what scripts/enrich-salons-google.ts stored
// in the salon's gtmScoreBreakdown, since most salons have no linked prospect.

type ProspectGoogle = { googleRating: number | null; googleReviewCount: number | null } | null | undefined;

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function salonGoogleInputs(
  prospect: ProspectGoogle,
  salonRating: number | null | undefined,
  breakdown: Record<string, unknown>,
): { googleRating: number | null; googleReviewCount: number | null } {
  return {
    googleRating: prospect?.googleRating ?? salonRating ?? numberOrNull(breakdown.googleRating),
    googleReviewCount: prospect?.googleReviewCount ?? numberOrNull(breakdown.googleReviewCount),
  };
}
