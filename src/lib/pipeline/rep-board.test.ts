import { describe, expect, it } from "vitest";
import { OPPORTUNITY_STAGE_ORDER } from "./stages";
import { REP_BOARD_COLUMNS, repBoardColumn } from "./rep-board";

describe("repBoardColumn", () => {
  it("maps every stage to exactly one known column", () => {
    const keys = REP_BOARD_COLUMNS.map((c) => c.key);
    for (const stage of OPPORTUNITY_STAGE_ORDER) {
      expect(keys).toContain(repBoardColumn(stage));
    }
  });

  it("groups stages as specified", () => {
    expect(repBoardColumn("A_CONTACTER")).toBe("a-contacter");
    expect(repBoardColumn("CONTACTE")).toBe("contacte");
    for (const s of ["R1_PROGRAMME", "R1_EFFECTUE", "NO_SHOW", "ANNULE"] as const) {
      expect(repBoardColumn(s)).toBe("rendez-vous");
    }
    for (const s of ["A_RELANCER", "DEVIS_ENVOYE", "ABONNE", "COMPTE_ACTIVE", "SIGNE", "ENCAISSE", "PERDU"] as const) {
      expect(repBoardColumn(s)).toBe("statut");
    }
  });

  it("exposes four columns in display order", () => {
    expect(REP_BOARD_COLUMNS.map((c) => c.label)).toEqual(["À contacter", "Contacté", "Rendez-vous", "Statut"]);
  });
});
