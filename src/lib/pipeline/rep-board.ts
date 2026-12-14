import type { OpportunityStage } from "@/generated/prisma/enums";

export type RepBoardColumnKey = "a-contacter" | "contacte" | "rendez-vous" | "statut";

export const REP_BOARD_COLUMNS: readonly { key: RepBoardColumnKey; label: string }[] = [
  { key: "a-contacter", label: "À contacter" },
  { key: "contacte", label: "Contacté" },
  { key: "rendez-vous", label: "Rendez-vous" },
  { key: "statut", label: "Statut" },
];

/** Groups the 13 pipeline stages into the four columns of the sales-rep board. */
export function repBoardColumn(stage: OpportunityStage): RepBoardColumnKey {
  switch (stage) {
    case "A_CONTACTER":
      return "a-contacter";
    case "CONTACTE":
      return "contacte";
    case "R1_PROGRAMME":
    case "R1_EFFECTUE":
    case "NO_SHOW":
    case "ANNULE":
      return "rendez-vous";
    case "A_RELANCER":
    case "DEVIS_ENVOYE":
    case "ABONNE":
    case "COMPTE_ACTIVE":
    case "SIGNE":
    case "ENCAISSE":
    case "PERDU":
      return "statut";
  }
}

const TIER_ORDER = ["S", "S_A_SOURCER", "A", "A_SOURCER", "B", "C", "D"];

type TierSortable = { tamTier: string | null; gtmPriority: string | null; gtmScore: number | null };

/** The TAM v5 tier, falling back to the GTM 1 bis priority when the salon has none. */
export function salonTier(s: Pick<TierSortable, "tamTier" | "gtmPriority">): string | null {
  const t = s.tamTier ?? s.gtmPriority;
  return t && TIER_ORDER.includes(t) ? t : null;
}

/** S first down to D, ungraded last; GTM score breaks ties. Returns a new array. */
export function sortByTier<T extends TierSortable>(salons: readonly T[]): T[] {
  const rank = (s: T) => {
    const t = salonTier(s);
    return t ? TIER_ORDER.indexOf(t) : TIER_ORDER.length;
  };
  return [...salons].sort((a, b) => rank(a) - rank(b) || (b.gtmScore ?? -1) - (a.gtmScore ?? -1));
}
