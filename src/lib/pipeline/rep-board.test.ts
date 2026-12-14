import { describe, expect, it } from "vitest";
import { OPPORTUNITY_STAGE_ORDER } from "./stages";
import { REP_BOARD_COLUMNS, repBoardColumn, sortByTier } from "./rep-board";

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

describe("sortByTier", () => {
  it("orders S > A > B > C > D > ungraded, then by GTM score", () => {
    const rows = [
      { id: "d82", tamTier: "D", gtmPriority: "D", gtmScore: 82 },
      { id: "none", tamTier: null, gtmPriority: null, gtmScore: 90 },
      { id: "a75", tamTier: "A", gtmPriority: "A", gtmScore: 75 },
      { id: "s60", tamTier: "S", gtmPriority: "B", gtmScore: 60 },
      { id: "a80", tamTier: null, gtmPriority: "A", gtmScore: 80 },
      { id: "b77", tamTier: "B", gtmPriority: "B", gtmScore: null },
    ];
    expect(sortByTier(rows).map((r) => r.id)).toEqual(["s60", "a80", "a75", "b77", "d82", "none"]);
  });

  it("does not mutate its input", () => {
    const rows = [{ id: "d", tamTier: "D", gtmPriority: null, gtmScore: 1 }, { id: "s", tamTier: "S", gtmPriority: null, gtmScore: 1 }];
    sortByTier(rows);
    expect(rows[0].id).toBe("d");
  });
});
