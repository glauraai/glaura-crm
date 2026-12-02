import type { Prisma } from "@/generated/prisma/client";

// A "warm" (CHAUD) account has already shown interest: it outranks any cold lead,
// whatever its fit score. Fit score then orders accounts inside the warm group.

export const WARM_SALON_STATUSES = ["INTERESSE", "A_RELANCER", "VISITE_FAITE"] as const;
export const WARM_OPPORTUNITY_STAGES = ["R1_PROGRAMME", "R1_EFFECTUE", "A_RELANCER", "DEVIS_ENVOYE"] as const;
export const CLOSED_SALON_STATUSES = ["SIGNE", "PAS_INTERESSE"] as const;
export const INBOUND_LABEL_FRAGMENT = "Lead entrant";

// Prisma filter matching open, non-archived warm salons.
export function warmSalonWhere(): Prisma.SalonWhereInput {
  return {
    archivedAt: null,
    status: { notIn: [...CLOSED_SALON_STATUSES] },
    OR: [
      { status: { in: [...WARM_SALON_STATUSES] } },
      { opportunities: { some: { stage: { in: [...WARM_OPPORTUNITY_STAGES] } } } },
      { priorityLabel: { contains: INBOUND_LABEL_FRAGMENT } },
    ],
  };
}

export function isWarmSalon(s: {
  status: string;
  priorityLabel?: string | null;
  archivedAt?: Date | null;
  opportunities?: ReadonlyArray<{ stage: string }>;
}): boolean {
  if (s.archivedAt) return false;
  if ((CLOSED_SALON_STATUSES as readonly string[]).includes(s.status)) return false;
  if ((WARM_SALON_STATUSES as readonly string[]).includes(s.status)) return true;
  if (s.priorityLabel?.includes(INBOUND_LABEL_FRAGMENT)) return true;
  return (s.opportunities ?? []).some((o) => (WARM_OPPORTUNITY_STAGES as readonly string[]).includes(o.stage));
}
