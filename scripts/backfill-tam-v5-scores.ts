import { PrismaClient } from "@/generated/prisma/client";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { normalizeBookingUrl, normalizeName, postalFromArrondissement } from "@/lib/prospection/match";
import { computeTamV5Score, type TamTier } from "@/lib/prospection/tam-v5";

async function main() {
  const apply = process.argv.includes("--apply");
  const prisma = new PrismaClient();

  try {
    // 1. Score all unscored Prospect rows (tamTier IS NULL)
    const unscoredProspects = await prisma.prospect.findMany({
      where: { tamTier: null },
      select: {
        id: true,
        sourceUrl: true,
        planityUrl: true,
        treatwellUrl: true,
        website: true,
        reviewCount: true,
        instagram: true,
        instagramFollowers: true,
        igStatus: true,
        activeSites: true,
        practitionerCount: true,
      },
    });

    const prospectTiers = new Map<TamTier, number>();
    const prospectUpdates = unscoredProspects.map((p) => {
      const hasPlanity = Boolean(p.planityUrl) || p.sourceUrl.includes("planity.com");
      const hasTreatwell = Boolean(p.treatwellUrl) || p.sourceUrl.includes("treatwell.fr");
      const hasFresha = p.sourceUrl.includes("fresha.com") || Boolean(p.website?.includes("fresha.com"));
      const hasOtherBooking = p.sourceUrl.includes("booksy.com") || Boolean(p.website);
      const res = computeTamV5Score({
        hasPlanity,
        hasTreatwell,
        hasFresha,
        hasOtherBooking,
        staffCount: p.practitionerCount,
        reviewCount: p.reviewCount,
        instagramHandle: p.instagram,
        instagramFollowers: p.instagramFollowers,
        igConfirmed: Boolean(p.instagram) && p.igStatus !== "INTROUVABLE" && p.igStatus !== "ERREUR",
        activeSites: p.activeSites ?? 1,
      });
      prospectTiers.set(res.tamTier, (prospectTiers.get(res.tamTier) ?? 0) + 1);
      return { id: p.id, ...res };
    });

    console.log(`Unscored Prospects (${unscoredProspects.length}):`, Object.fromEntries(prospectTiers));

    if (apply && prospectUpdates.length > 0) {
      const chunk = 100;
      for (let i = 0; i < prospectUpdates.length; i += chunk) {
        const batch = prospectUpdates.slice(i, i + chunk);
        await prisma.$transaction(
          batch.map((u) =>
            prisma.prospect.update({
              where: { id: u.id },
              data: {
                tamTier: u.tamTier,
                tamFitScore: u.tamFitScore,
                tamPriority: u.tamPriority,
                tamMrrEur: u.tamMrrEur,
                tamTargetOffer: u.tamTargetOffer,
                isAccountHead: true,
              },
            }),
          ),
        );
      }
      console.log(`Updated ${prospectUpdates.length} unscored Prospects.`);
    }

    // 2. Score all non-archived Salon rows (Salons et suivi) — inherit from matching TAM v5 Prospect first, else compute v5
    const [allProspects, salons] = await Promise.all([
      prisma.prospect.findMany({
        where: { tamTier: { not: null } },
        select: {
          id: true,
          salonId: true,
          name: true,
          postalCode: true,
          siret: true,
          instagram: true,
          planityUrl: true,
          treatwellUrl: true,
          sourceUrl: true,
          tamTier: true,
          tamFitScore: true,
          tamPriority: true,
        },
      }),
      prisma.salon.findMany({
        where: { archivedAt: null },
        select: {
          id: true,
          name: true,
          arrondissement: true,
          address: true,
          siret: true,
          instagram: true,
          bookingTool: true,
          bookingUrl: true,
          gtmScoreBreakdown: true,
        },
      }),
    ]);

    type PTam = (typeof allProspects)[number];
    const bySalonId = new Map<string, PTam>();
    const bySiret = new Map<string, PTam>();
    const byIg = new Map<string, PTam>();
    const byUrl = new Map<string, PTam>();
    const byNameCp = new Map<string, PTam>();

    const better = (a: PTam | undefined, b: PTam) =>
      !a || (b.tamPriority ?? 0) > (a.tamPriority ?? 0) ? b : a;

    for (const p of allProspects) {
      if (p.salonId) bySalonId.set(p.salonId, better(bySalonId.get(p.salonId), p));
      if (p.siret) bySiret.set(p.siret.trim(), better(bySiret.get(p.siret.trim()), p));
      const ig = normalizeInstagramHandle(p.instagram);
      if (ig) byIg.set(ig, better(byIg.get(ig), p));
      for (const raw of [p.planityUrl, p.treatwellUrl, p.sourceUrl]) {
        const u = raw ? normalizeBookingUrl(raw) : null;
        if (u) byUrl.set(u, better(byUrl.get(u), p));
      }
      if (p.postalCode) {
        const k = `${normalizeName(p.name)}|${p.postalCode.trim()}`;
        byNameCp.set(k, better(byNameCp.get(k), p));
      }
    }

    const salonTiers = new Map<string, number>();
    let inherited = 0;
    let computed = 0;
    const salonUpdates = salons.map((s) => {
      const ig = normalizeInstagramHandle(s.instagram);
      const url = s.bookingUrl ? normalizeBookingUrl(s.bookingUrl) : null;
      const cp = postalFromArrondissement(s.arrondissement) ?? s.address?.match(/\b\d{5}\b/)?.[0] ?? null;
      const matched =
        bySalonId.get(s.id) ??
        (s.siret ? bySiret.get(s.siret.trim()) : undefined) ??
        (url ? byUrl.get(url) : undefined) ??
        (ig ? byIg.get(ig) : undefined) ??
        (cp ? byNameCp.get(`${normalizeName(s.name)}|${cp}`) : undefined);

      let gtmPriority: string;
      let gtmScore: number;
      if (matched && matched.tamTier) {
        inherited++;
        gtmPriority = matched.tamTier;
        gtmScore = Math.round(matched.tamFitScore ?? 0);
      } else {
        computed++;
        const bd = (s.gtmScoreBreakdown ?? {}) as { igFollowers?: number | null; reviewCount?: number | null };
        const res = computeTamV5Score({
          hasPlanity: s.bookingTool === "PLANITY" || Boolean(s.bookingUrl?.includes("planity.com")),
          hasTreatwell: s.bookingTool === "TREATWELL" || Boolean(s.bookingUrl?.includes("treatwell.fr")),
          hasFresha: s.bookingTool === "FRESHA" || Boolean(s.bookingUrl?.includes("fresha.com")),
          hasOtherBooking: ["BOOKSY", "ACUITY", "SITE", "OTHER"].includes(s.bookingTool),
          reviewCount: bd.reviewCount ?? 0,
          instagramHandle: ig,
          instagramFollowers: bd.igFollowers ?? null,
          igConfirmed: Boolean(ig),
          activeSites: 1,
        });
        gtmPriority = res.tamTier;
        gtmScore = Math.round(res.tamFitScore);
      }
      salonTiers.set(gtmPriority, (salonTiers.get(gtmPriority) ?? 0) + 1);
      return { id: s.id, gtmPriority, gtmScore };
    });

    console.log(`Salons (${salons.length} active, inherited=${inherited}, computed=${computed}):`, Object.fromEntries(salonTiers));

    if (apply && salonUpdates.length > 0) {
      const now = new Date();
      const chunk = 100;
      for (let i = 0; i < salonUpdates.length; i += chunk) {
        const batch = salonUpdates.slice(i, i + chunk);
        await prisma.$transaction(
          batch.map((u) =>
            prisma.salon.update({
              where: { id: u.id },
              data: { gtmPriority: u.gtmPriority, gtmScore: u.gtmScore, gtmScoredAt: now },
            }),
          ),
        );
      }
      console.log(`Updated ${salonUpdates.length} Salons with TAM v5 tiers & scores.`);
    }

    if (!apply) console.log("\n[DRY RUN] Re-run with --apply to commit.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
