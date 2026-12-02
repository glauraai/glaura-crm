import { isManagerOrAdmin } from "@/lib/roles";
import { CLAIMABLE_PRIORITIES } from "@/lib/gtm/fit-priority";

export type ClaimGateProspect = {
  gtmPriority?: string | null;
  gtmScoreBreakdown?: unknown;
};

function isInboundProspect(prospect: ClaimGateProspect): boolean {
  const flags = (prospect.gtmScoreBreakdown as { timingFlags?: unknown } | null | undefined)?.timingFlags;
  return Array.isArray(flags) && flags.includes("Lead entrant");
}

/**
 * Commercials may only claim the best accounts (priority A/B) or inbound leads;
 * managers and admins can claim anything.
 */
export function canClaimProspect(user: { role?: string | null }, prospect: ClaimGateProspect): boolean {
  if (isManagerOrAdmin(user)) return true;
  if (isInboundProspect(prospect)) return true;
  return (CLAIMABLE_PRIORITIES as readonly (string | null | undefined)[]).includes(prospect.gtmPriority);
}
