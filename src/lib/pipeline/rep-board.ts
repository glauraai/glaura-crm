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
