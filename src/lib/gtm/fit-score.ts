// Fit score ("score d'adéquation") — replaces the GTM "1 bis" score.
//
// Calibration: the old score ranked signed salons BELOW unsigned ones (AUC 0.40 on
// 50 signed salons). This design was fitted on those same 50 signatures and reached
// AUC 0.73 in a backtest; the top 20% of accounts by score held 28 of the 50
// signatures. Weights and thresholds (fit-priority.ts) rest on a small sample and
// MUST be re-checked monthly (npm run fit:dry-run) as more salons sign.
//
// Max 100 points: métier 30, Instagram 20, zone 15, réservation 10, présence en ligne 10,
// vidéos 10, équipe 5.
// Instagram benchmark (Dec 2026, 50 signed vs 150 unsigned salons, live Graph data):
// signed salons had an Instagram account more often (76% vs 54%), clustered at 500–5,000
// followers (66% vs 33%; median 1.3k vs 3.8k) and posted ≥1 video/week more often
// (29% vs 16%) — hence the 500–5,000 audience band and vidéos at 10.
// "Présence en ligne": fewer Google reviews scores higher (benchmarked, see presenceBand);
// booking-page reviews follow the same direction but are not benchmarked yet.
// Timing signals are not points: they are returned as timingFlags to order inside a tier.

import { FIT_THRESHOLD_A, FIT_THRESHOLD_B, type FitPriority } from "./fit-priority";
import type { GtmCriterionBreakdown, SalesAngle } from "./scoring";

export const FIT_SCORE_VERSION = "fit-v1";

export type FitScoreInput = {
  alreadyClient?: boolean;
  isChainOrFranchise?: boolean;
  isInboundLead?: boolean;
  name?: string | null;
  metiers?: readonly string[] | null; // Metier enum values
  aiSpecialty?: string | null; // nails | both | beauty | hair | barber | spa
  instagramHandle?: string | null;
  igStatus?: string | null; // A_FAIRE | CONFIRME | A_VALIDER | INTROUVABLE | ERREUR
  instagramFollowers?: number | null;
  tiktokFollowers?: number | null;
  bookingTool?: string | null; // BookingTool enum value
  hasPlanity?: boolean;
  hasTreatwell?: boolean;
  hasOtherBookingTool?: boolean;
  postalCode?: string | null;
  zone?: string | null;
  address?: string | null;
  arrondissement?: number | string | null;
  staffCount?: number | null;
  videosPerWeek?: number | null;
  googleRating?: number | null;
  googleReviewCount?: number | null;
  bookingReviewCount?: number | null; // Planity / Treatwell / Fresha directory reviews
  postsVideos?: boolean;
  bookingFriction?: boolean;
  hasUnreachableReview?: boolean;
  threeMonthGrowthPct?: number | null;
  isRecentOpening?: boolean;
  hiringSignal?: boolean;
};

export type FitScoreResult = {
  score: number | null; // null for EXCLU / CHAINE / HORS_CIBLE
  priority: FitPriority;
  angle: SalesAngle | null;
  dataGaps: string[];
  timingFlags: string[];
  filterReason: string | null;
  breakdown: GtmCriterionBreakdown[];
};

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const NAME_KEYWORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["ONGLES", /ongle|nail|manucure|pedicure/],
  ["ESTHETIQUE", /esthet|institut|beaute|beauty|cils|lash|sourcil|brow|epil|soin/],
  ["SPA", /\bspa\b|massage|bien-etre|bien etre|hammam/],
  ["BARBIER", /barber|barbier/],
  ["COIFFURE", /coiff|hair|cheveu/],
];

export function inferMetiersFromName(name: string | null | undefined): string[] {
  if (!name) return [];
  const n = normalize(name);
  return NAME_KEYWORDS.filter(([, re]) => re.test(n)).map(([metier]) => metier);
}

const SPECIALTY_TO_METIERS: Record<string, string[]> = {
  nails: ["ONGLES"],
  both: ["ONGLES"],
  beauty: ["ESTHETIQUE"],
  hair: ["COIFFURE"],
  barber: ["BARBIER"],
  spa: ["SPA"],
};

function resolveMetiers(input: FitScoreInput): string[] {
  if (input.metiers && input.metiers.length > 0) return [...input.metiers];
  const fromAi = SPECIALTY_TO_METIERS[(input.aiSpecialty ?? "").toLowerCase()];
  if (fromAi) return fromAi;
  return inferMetiersFromName(input.name);
}

const HIGH_METIERS = new Set(["ESTHETIQUE", "ONGLES", "SPA"]);

const OUTER_SIGNING_DEPTS = new Set(["91", "93", "94", "95", "77"]);
const MID_DEPTS = new Set(["92", "78"]);

const ZONE_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^paris/, "75"],
  [/essonne/, "91"],
  [/seine-saint-denis/, "93"],
  [/val-de-marne/, "94"],
  [/val-d.?oise/, "95"],
  [/seine-et-marne/, "77"],
  [/hauts-de-seine/, "92"],
  [/yvelines/, "78"],
];

export function resolveDepartment(input: FitScoreInput): string | null {
  const pc = input.postalCode?.trim() ?? "";
  if (/^\d{5}$/.test(pc)) return pc.slice(0, 2);
  const zone = normalize(input.zone ?? "");
  const code = zone.match(/^(\d{2})\b/);
  if (code) return code[1];
  for (const [re, dept] of ZONE_NAMES) if (re.test(zone)) return dept;
  // The arrondissement field holds a mix of Paris arrondissements (1–20), department
  // codes ("93") and full postal codes ("93160"), depending on the import.
  const arr = String(input.arrondissement ?? "").trim();
  if (/^\d{5}$/.test(arr)) return arr.slice(0, 2);
  if (/^\d{2}$/.test(arr) && Number(arr) > 20) return arr;
  if (/^\d{1,2}(e|er|ème)?$/i.test(arr) && Number.parseInt(arr, 10) >= 1 && Number.parseInt(arr, 10) <= 20) return "75";
  const addr = input.address?.match(/\b(\d{5})\b/);
  return addr ? addr[1].slice(0, 2) : null;
}

type BookingBand = { points: number; detail: string };

// Sales decision (2026-12-02): salons already taking bookings through a tool are
// prioritised over salons with none — they already book online, so moving them to
// Glaura is a switch, not a new habit. Every tool scores the same. Note the signed
// history does not favour Treatwell (1 of 70 signed): revisit after a month of data.
const BOOKING_TOOL_POINTS = 10;
const NO_BOOKING_TOOL_POINTS = 0;

const BOOKING_TOOL_LABEL: Record<string, string> = {
  PLANITY: "Planity",
  TREATWELL: "Treatwell",
  FRESHA: "Fresha",
  BOOKSY: "Booksy",
  ACUITY: "Acuity",
  SITE: "Site propre",
  OTHER: "Autre outil",
};

function bookingBand(input: FitScoreInput): BookingBand {
  const tool = (input.bookingTool ?? "").toUpperCase();
  const detected = [
    BOOKING_TOOL_LABEL[tool],
    input.hasPlanity ? "Planity" : null,
    input.hasTreatwell ? "Treatwell" : null,
    input.hasOtherBookingTool ? "Fresha / Booksy" : null,
  ].filter((d): d is string => Boolean(d));
  const unique = [...new Set(detected)];
  if (unique.length === 0) return { points: NO_BOOKING_TOOL_POINTS, detail: "Aucun outil détecté" };
  return { points: BOOKING_TOOL_POINTS, detail: unique.join(" + ") };
}

// Benchmark Dec 2026 (Google Places, 24 signed vs 82 unsigned salons matched): signed
// salons had FEWER Google reviews (median 36 vs 75; 58% under 50 vs 40%), and a
// "4.5+ with 50+ reviews" rule matched 25% of signed vs 46% of unsigned. Like the
// Instagram audience, smaller/younger businesses sign more, so fewer reviews scores higher.
// Rating showed no clear direction and is not scored.
const SMALL_REVIEW_MAX = 50;
const MID_REVIEW_MAX = 150;

type PresenceBand = { points: number; detail: string; unknown: boolean };

function fmtFr(n: number, digits = 0): string {
  return n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function presenceBand(input: FitScoreInput): PresenceBand {
  const rating = input.googleRating ?? null;
  const count = input.googleReviewCount ?? null;
  const googleKnown = rating != null || count != null;
  let googlePts = 2;
  let googleDetail: string | null = null;
  if (googleKnown) {
    googlePts = count == null ? 2 : count < SMALL_REVIEW_MAX ? 5 : count < MID_REVIEW_MAX ? 2 : 0;
    const ratingTxt = rating != null ? fmtFr(rating, 1) : "?";
    googleDetail = count != null ? `Google ${ratingTxt} (${fmtFr(count)} avis)` : `Google ${ratingTxt}`;
  }

  const booking = input.bookingReviewCount ?? null;
  const bookingKnown = booking != null && booking > 0;
  let bookingPts = 2;
  let bookingDetail: string | null = null;
  if (bookingKnown) {
    // Not benchmarked yet; follows the Google / Instagram finding (smaller scores higher).
    bookingPts = booking < SMALL_REVIEW_MAX ? 5 : 1;
    bookingDetail = `${fmtFr(booking)} avis sur la page de réservation`;
  }

  const details = [googleDetail, bookingDetail].filter((d): d is string => d != null);
  return {
    points: googlePts + bookingPts,
    detail: details.length > 0 ? details.join(" · ") : "Inconnu",
    unknown: !googleKnown && !bookingKnown,
  };
}

function sign(points: number, maxPoints: number, key: string, label: string, detail: string): GtmCriterionBreakdown {
  return { key, label, points, maxPoints, detail };
}

function gateResult(priority: FitPriority, filterReason: string): FitScoreResult {
  return { score: null, priority, angle: null, dataGaps: [], timingFlags: [], filterReason, breakdown: [] };
}

function pickAngle(input: FitScoreInput, ctx: { audience: number; videoPts: number; staffPts: number }): SalesAngle {
  if (input.hasPlanity && input.hasTreatwell) return "Synchronisation d'agenda";
  if (input.hasUnreachableReview) return "Messages et appels hors horaires (Laura IA)";
  if (input.bookingFriction || ctx.videoPts >= 10) return "Réservation depuis les vidéos";
  if (ctx.audience >= 2000 && ctx.audience <= 20000) return "Acquisition et conversion";
  if (ctx.staffPts === 5 && ctx.audience < 1000 && ctx.videoPts <= 4) return "Gestion et pilotage";
  return "Fidélisation et marketing";
}

export function scoreSalonFit(input: FitScoreInput): FitScoreResult {
  if (input.alreadyClient) return gateResult("EXCLU", "Déjà client Glaura (exclu du scoring).");
  if (input.isChainOrFranchise) return gateResult("CHAINE", "Chaîne ou franchise — à remonter aux cofondateurs.");

  const hasIgHandle = Boolean(input.instagramHandle?.trim());
  const igConfirmedMissing = !hasIgHandle && input.igStatus === "INTROUVABLE";
  const igUnverified = !hasIgHandle && !igConfirmedMissing;
  if (igConfirmedMissing && !input.isInboundLead) {
    return gateResult("HORS_CIBLE", "Aucun Instagram actif confirmé (Hors cible).");
  }

  const dataGaps: string[] = [];

  // Métier (30)
  const metiers = resolveMetiers(input);
  const metierKnown = metiers.length > 0;
  let metierPts: number;
  let metierDetail: string;
  if (!metierKnown) {
    metierPts = 12;
    metierDetail = "Métier inconnu (valeur provisoire)";
    dataGaps.push("métier");
  } else if (metiers.some((m) => HIGH_METIERS.has(m))) {
    metierPts = 30;
    metierDetail = metiers.join(", ");
  } else if (metiers.includes("COIFFURE")) {
    metierPts = 10;
    metierDetail = "Coiffure";
  } else {
    metierPts = 0;
    metierDetail = metiers.join(", ");
  }

  // Instagram (20)
  const audience = Math.max(input.instagramFollowers ?? 0, input.tiktokFollowers ?? 0);
  let igPts = 0;
  let igDetail = "Aucun Instagram confirmé";
  if (hasIgHandle) {
    igPts = 15;
    igDetail = "Compte Instagram présent";
    // Benchmark Dec 2026: signed salons cluster at 500–5,000 followers (66% vs 33% of
    // unsigned); 5,000+ accounts are under-represented among signatures.
    if (audience >= 500 && audience < 5000) {
      igPts += 5;
      igDetail = `${audience.toLocaleString("fr-FR")} abonnés (zone idéale)`;
    } else if (audience >= 5000 && audience <= 20000) {
      igPts += 2;
      igDetail = `${audience.toLocaleString("fr-FR")} abonnés`;
    } else if (audience > 0) {
      igDetail = `${audience.toLocaleString("fr-FR")} abonnés`;
    }
  } else if (igUnverified) {
    igDetail = "IG non vérifié";
    dataGaps.push("Instagram");
  }

  // Booking (15)
  const booking = bookingBand(input);

  // Zone (15)
  const dept = resolveDepartment(input);
  let zonePts = 8;
  let zoneDetail = "Zone inconnue";
  if (dept) {
    zonePts = OUTER_SIGNING_DEPTS.has(dept) ? 15 : dept === "75" ? 10 : MID_DEPTS.has(dept) ? 6 : 0;
    zoneDetail = `Département ${dept}`;
  } else {
    dataGaps.push("zone");
  }

  // Team (5)
  const staff = input.staffCount ?? null;
  const staffPts = staff == null ? 3 : staff >= 2 && staff <= 10 ? 5 : staff === 1 ? 3 : 2;
  if (staff == null) dataGaps.push("nombre d’agendas");

  // Video cadence (5)
  const vpw = input.videosPerWeek ?? null;
  let videoPts: number;
  let videoDetail: string;
  if (vpw != null && vpw >= 1) {
    videoPts = 10;
    videoDetail = "≥ 1 vidéo / semaine";
  } else if ((vpw != null && vpw > 0) || input.postsVideos) {
    videoPts = 6;
    videoDetail = "Vidéos ponctuelles";
  } else if (vpw === 0) {
    videoPts = 0;
    videoDetail = "Aucune vidéo confirmée";
  } else {
    videoPts = 4;
    videoDetail = "Inconnu";
    dataGaps.push("vidéos");
  }

  // Online presence (10)
  const presence = presenceBand(input);
  if (presence.unknown) dataGaps.push("présence en ligne");

  const breakdown: GtmCriterionBreakdown[] = [
    sign(metierPts, 30, "metier", "Métier", metierDetail),
    sign(igPts, 20, "instagram", "Instagram", igDetail),
    sign(booking.points, 10, "booking_tools", "Outil de réservation", booking.detail),
    sign(zonePts, 15, "zone", "Zone", zoneDetail),
    sign(presence.points, 10, "online_presence", "Présence en ligne", presence.detail),
    sign(staffPts, 5, "staff", "Nombre d’agendas", staff != null ? `${staff} praticien(s)` : "Inconnu"),
    sign(videoPts, 10, "videos", "Vidéos IG / TikTok", videoDetail),
  ];
  const score = breakdown.reduce((sum, item) => sum + item.points, 0);

  const timingFlags: string[] = [];
  if (input.isInboundLead) timingFlags.push("Lead entrant");
  if (input.hasUnreachableReview) timingFlags.push("Avis « impossible à joindre »");
  if ((input.threeMonthGrowthPct ?? 0) >= 15) timingFlags.push(`Croissance audience +${input.threeMonthGrowthPct}% (3 mois)`);
  if (input.isRecentOpening) timingFlags.push("Ouverture récente");
  if (input.hiringSignal) timingFlags.push("Recrutement en cours");

  let priority: FitPriority;
  if (input.isInboundLead) priority = "A";
  else if (!metierKnown || igUnverified) priority = "A_QUALIFIER";
  else if (score >= FIT_THRESHOLD_A) priority = "A";
  else if (score >= FIT_THRESHOLD_B) priority = "B";
  else priority = "C";

  return {
    score,
    priority,
    angle: pickAngle(input, { audience, videoPts, staffPts }),
    dataGaps,
    timingFlags,
    filterReason: null,
    breakdown,
  };
}
