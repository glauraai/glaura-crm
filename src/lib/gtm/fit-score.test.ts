import { describe, expect, it } from "vitest";
import { inferMetiersFromName, scoreSalonFit, type FitScoreInput } from "./fit-score";

const base: FitScoreInput = {
  metiers: ["ESTHETIQUE"],
  instagramHandle: "salon",
  igStatus: "CONFIRME",
};

function pts(r: ReturnType<typeof scoreSalonFit>, key: string) {
  return r.breakdown.find((b) => b.key === key)?.points;
}

describe("gates", () => {
  it("alreadyClient -> EXCLU first", () => {
    const r = scoreSalonFit({ ...base, alreadyClient: true, isChainOrFranchise: true });
    expect(r).toMatchObject({ score: null, priority: "EXCLU" });
    expect(r.filterReason).toBeTruthy();
  });
  it("chain -> CHAINE", () => {
    expect(scoreSalonFit({ ...base, isChainOrFranchise: true })).toMatchObject({ score: null, priority: "CHAINE" });
  });
  it("IG confirmed missing -> HORS_CIBLE, unless inbound", () => {
    const input = { ...base, instagramHandle: null, igStatus: "INTROUVABLE" };
    expect(scoreSalonFit(input)).toMatchObject({ score: null, priority: "HORS_CIBLE" });
    const inbound = scoreSalonFit({ ...input, isInboundLead: true });
    expect(inbound.priority).toBe("A");
    expect(inbound.score).not.toBeNull();
  });
});

describe("métier", () => {
  it.each([
    [["ESTHETIQUE"], 30],
    [["ONGLES"], 30],
    [["SPA"], 30],
    [["COIFFURE", "ONGLES"], 30],
    [["COIFFURE"], 10],
    [["BARBIER"], 0],
    [["AUTRE"], 0],
  ])("%j -> %i", (metiers, expected) => {
    expect(pts(scoreSalonFit({ ...base, metiers }), "metier")).toBe(expected);
  });
  it("unknown -> 12 + data gap", () => {
    const r = scoreSalonFit({ instagramHandle: "x", igStatus: "CONFIRME" });
    expect(pts(r, "metier")).toBe(12);
    expect(r.dataGaps).toContain("métier");
  });
  it("falls back to aiSpecialty then name", () => {
    expect(pts(scoreSalonFit({ ...base, metiers: [], aiSpecialty: "nails" }), "metier")).toBe(30);
    expect(pts(scoreSalonFit({ ...base, metiers: [], aiSpecialty: "hair" }), "metier")).toBe(10);
    expect(pts(scoreSalonFit({ ...base, metiers: undefined, name: "Institut Éclat" }), "metier")).toBe(30);
  });
});

describe("inferMetiersFromName", () => {
  it("is accent and case insensitive", () => {
    expect(inferMetiersFromName("BEAUTÉ Divine")).toEqual(["ESTHETIQUE"]);
    expect(inferMetiersFromName("Onglerie Chez Léa - Manucure")).toEqual(["ONGLES"]);
    expect(inferMetiersFromName("Bien-être & Hammam")).toEqual(["SPA"]);
    expect(inferMetiersFromName("Barbier de Paris")).toEqual(["BARBIER"]);
    expect(inferMetiersFromName("Salon de coiffure Marie")).toEqual(["COIFFURE"]);
  });
  it("returns all matches and [] when none", () => {
    expect(inferMetiersFromName("Hair & Nails Studio").sort()).toEqual(["COIFFURE", "ONGLES"]);
    expect(inferMetiersFromName("Chez Paulette")).toEqual([]);
  });
});

describe("instagram", () => {
  it("handle -> 15, +5 for 500-4999 followers, +2 for 5000-20000", () => {
    expect(pts(scoreSalonFit(base), "instagram")).toBe(15);
    expect(pts(scoreSalonFit({ ...base, instagramFollowers: 499 }), "instagram")).toBe(15);
    expect(pts(scoreSalonFit({ ...base, instagramFollowers: 500 }), "instagram")).toBe(20);
    expect(pts(scoreSalonFit({ ...base, instagramFollowers: 4999 }), "instagram")).toBe(20);
    expect(pts(scoreSalonFit({ ...base, instagramFollowers: 5000 }), "instagram")).toBe(17);
    expect(pts(scoreSalonFit({ ...base, tiktokFollowers: 20000 }), "instagram")).toBe(17);
    expect(pts(scoreSalonFit({ ...base, instagramFollowers: 20001 }), "instagram")).toBe(15);
  });
  it("no handle, unverified -> 0 + gap", () => {
    const r = scoreSalonFit({ ...base, instagramHandle: null, igStatus: "A_FAIRE" });
    expect(pts(r, "instagram")).toBe(0);
    expect(r.dataGaps).toContain("Instagram");
  });
});

describe("booking", () => {
  it.each([
    [{ bookingTool: "ACUITY" }, 10],
    [{ bookingTool: "SITE" }, 10],
    [{ bookingTool: "PLANITY" }, 10],
    [{ bookingTool: "FRESHA" }, 10],
    [{ bookingTool: "BOOKSY" }, 10],
    [{ bookingTool: "TREATWELL" }, 10],
    [{ bookingTool: "OTHER" }, 10],
    [{ hasTreatwell: true }, 10],
    [{ hasPlanity: true }, 10],
    [{ hasOtherBookingTool: true }, 10],
    [{ bookingTool: "NONE" }, 0],
    [{}, 0],
  ])("%j -> %i", (extra, expected) => {
    expect(pts(scoreSalonFit({ ...base, ...extra }), "booking_tools")).toBe(expected);
  });
  it("names every tool detected once", () => {
    const r = scoreSalonFit({ ...base, bookingTool: "PLANITY", hasPlanity: true, hasTreatwell: true });
    expect(r.breakdown.find((c) => c.key === "booking_tools")?.detail).toBe("Planity + Treatwell");
  });
  it("ranks a salon with a tool above the same salon without one", () => {
    const withTool = scoreSalonFit({ ...base, bookingTool: "TREATWELL" }).score ?? 0;
    const without = scoreSalonFit({ ...base, bookingTool: "NONE" }).score ?? 0;
    expect(withTool - without).toBe(10);
  });
});

describe("zone", () => {
  it.each([
    [{ postalCode: "91000" }, 15],
    [{ postalCode: "93100" }, 15],
    [{ postalCode: "94000" }, 15],
    [{ postalCode: "95000" }, 15],
    [{ postalCode: "77000" }, 15],
    [{ postalCode: "75011" }, 10],
    [{ arrondissement: 11 }, 10],
    [{ arrondissement: "93160" }, 15],
    [{ arrondissement: "77" }, 15],
    [{ arrondissement: "92" }, 6],
    [{ arrondissement: "14000" }, 0],
    [{ zone: "Paris 11e" }, 10],
    [{ postalCode: "92100" }, 6],
    [{ address: "3 rue X, 78000 Versailles" }, 6],
    [{ postalCode: "69001" }, 0],
    [{}, 8],
  ])("%j -> %i", (extra, expected) => {
    expect(pts(scoreSalonFit({ ...base, ...extra }), "zone")).toBe(expected);
  });
});

describe("team and videos", () => {
  it.each([[2, 5], [10, 5], [1, 3], [11, 2], [null, 3]])("staff %s -> %s", (staffCount, expected) => {
    expect(pts(scoreSalonFit({ ...base, staffCount }), "staff")).toBe(expected);
  });
  it.each([
    [{ videosPerWeek: 1 }, 10],
    [{ videosPerWeek: 0.5 }, 6],
    [{ postsVideos: true }, 6],
    [{ videosPerWeek: 0 }, 0],
    [{}, 4],
  ])("%j -> %i", (extra, expected) => {
    expect(pts(scoreSalonFit({ ...base, ...extra }), "videos")).toBe(expected);
  });
});

describe("online presence", () => {
  it.each([
    [{}, 4],
    [{ googleRating: 4.5, googleReviewCount: 50 }, 4],
    [{ googleRating: 4.4, googleReviewCount: 200 }, 2],
    [{ googleRating: 4.8, googleReviewCount: 49 }, 7],
    [{ googleRating: 4.8, googleReviewCount: null }, 4],
    [{ googleRating: null, googleReviewCount: 80 }, 4],
    [{ bookingReviewCount: 50 }, 3],
    [{ bookingReviewCount: 49 }, 7],
    [{ bookingReviewCount: 1 }, 7],
    [{ bookingReviewCount: 0 }, 4],
    [{ bookingReviewCount: null }, 4],
    [{ googleRating: 4.7, googleReviewCount: 132, bookingReviewCount: 64 }, 3],
    [{ googleRating: 3.9, googleReviewCount: 10, bookingReviewCount: 3 }, 10],
  ])("%j -> %i", (extra, expected) => {
    expect(pts(scoreSalonFit({ ...base, ...extra }), "online_presence")).toBe(expected);
  });
  it("detail in French and max 10", () => {
    const r = scoreSalonFit({ ...base, googleRating: 4.7, googleReviewCount: 132, bookingReviewCount: 64 });
    const item = r.breakdown.find((b) => b.key === "online_presence");
    expect(item?.maxPoints).toBe(10);
    expect(item?.detail).toBe("Google 4,7 (132 avis) · 64 avis sur la page de réservation");
  });
  it("flags a data gap only when both parts are unknown", () => {
    expect(scoreSalonFit(base).dataGaps).toContain("présence en ligne");
    expect(scoreSalonFit({ ...base, googleRating: 4, googleReviewCount: 5 }).dataGaps).not.toContain("présence en ligne");
    expect(scoreSalonFit({ ...base, bookingReviewCount: 5 }).dataGaps).not.toContain("présence en ligne");
  });
  it("breakdown totals 100 max", () => {
    const r = scoreSalonFit(base);
    expect(r.breakdown.reduce((n, b) => n + b.maxPoints, 0)).toBe(100);
  });
});

describe("priority", () => {
  it("inbound lead is always A", () => {
    expect(scoreSalonFit({ ...base, metiers: ["BARBIER"], isInboundLead: true }).priority).toBe("A");
  });
  it("unknown métier -> A_QUALIFIER with score", () => {
    const r = scoreSalonFit({ instagramHandle: "x", igStatus: "CONFIRME" });
    expect(r.priority).toBe("A_QUALIFIER");
    expect(r.score).not.toBeNull();
  });
  it("unverified IG -> A_QUALIFIER", () => {
    expect(scoreSalonFit({ ...base, instagramHandle: null, igStatus: "A_FAIRE" }).priority).toBe("A_QUALIFIER");
  });
  it("62 is A, 61 is B", () => {
    // ONGLES 30 + IG 15 + no tool 0 + zone 69 -> 0 + staff 5 + occasional videos 6 + presence (Google <50 5 + booking 50+ 1) = 62
    const common = { ...base, metiers: ["ONGLES"], bookingTool: "NONE", postalCode: "69001", staffCount: 3, videosPerWeek: 0.5 } as const;
    const s62 = scoreSalonFit({ ...common, googleReviewCount: 10, bookingReviewCount: 60 });
    expect(s62.score).toBe(62);
    expect(s62.priority).toBe("A");
    // same, but presence (Google 150+ 0 + booking <50 5) = 61
    const s61 = scoreSalonFit({ ...common, googleReviewCount: 200, bookingReviewCount: 10 });
    expect(s61.score).toBe(61);
    expect(s61.priority).toBe("B");
  });
  it("50 is B, 49 is C", () => {
    // COIFFURE 10 + IG 15 + Planity 10 + zone 0 + staff unknown 3 + video 10 + presence (Google 150+ 0 + booking unknown 2) = 50
    const common = { ...base, metiers: ["COIFFURE"], bookingTool: "PLANITY", postalCode: "69001", staffCount: null, videosPerWeek: 1, googleReviewCount: 200 } as const;
    const s50 = scoreSalonFit({ ...common });
    expect(s50.score).toBe(50);
    expect(s50.priority).toBe("B");
    // same, but booking-page reviews 50+ (1) = 49
    const s49 = scoreSalonFit({ ...common, bookingReviewCount: 60 });
    expect(s49.score).toBe(49);
    expect(s49.priority).toBe("C");
  });
});

describe("timing flags and angle", () => {
  it("collects flags", () => {
    const r = scoreSalonFit({ ...base, isInboundLead: true, hasUnreachableReview: true, threeMonthGrowthPct: 15, isRecentOpening: true, hiringSignal: true });
    expect(r.timingFlags).toHaveLength(5);
    expect(scoreSalonFit({ ...base, threeMonthGrowthPct: 14 }).timingFlags).toEqual([]);
  });
  it("angle", () => {
    expect(scoreSalonFit({ ...base, hasPlanity: true, hasTreatwell: true }).angle).toBe("Synchronisation d'agenda");
    expect(scoreSalonFit({ ...base, hasUnreachableReview: true }).angle).toBe("Messages et appels hors horaires (Laura IA)");
  });
});
