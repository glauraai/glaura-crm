/**
 * Read-only dry run of the fit score (src/lib/gtm/fit-score.ts) over all
 * non-archived salons. Prints priority counts, the score histogram and, for SIGNE
 * salons (scored as if they were not clients), the share landing in A and A+B and
 * the AUC of signed vs not signed. Writes nothing.
 *
 * Usage: npm run fit:dry-run
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

type Scored = { signed: boolean; score: number | null; priority: string };

// AUC = P(score of a random signed salon > score of a random unsigned one), ties count 1/2.
function computeAuc(rows: ReadonlyArray<{ signed: boolean; score: number }>): number | null {
  const pos = rows.filter((r) => r.signed).map((r) => r.score);
  const neg = rows.filter((r) => !r.signed).map((r) => r.score);
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "n/a");

async function main() {
  const { prisma } = await import("@/lib/db");
  const { scoreSalonFit } = await import("@/lib/gtm/fit-score");
  const { computeThreeMonthAudienceGrowth } = await import("@/lib/gtm/scoring");
  const { parseLeadNotes } = await import("@/lib/gtm/notes-parser");

  try {
    const salons = await prisma.salon.findMany({
      where: { archivedAt: null },
      include: {
        prospect: {
          select: {
            planityUrl: true,
            treatwellUrl: true,
            instagramFollowers: true,
            igStatus: true,
            aiOwnership: true,
            aiSpecialty: true,
            activeSites: true,
            notes: true,
            reviewCount: true,
            googleRating: true,
            googleReviewCount: true,
            postalCode: true,
            zone: true,
          },
        },
        socialSnapshots: { orderBy: { monthKey: "asc" }, take: 6 },
      },
    });

    const rows: Scored[] = salons.map((s) => {
      const growth = computeThreeMonthAudienceGrowth(s.socialSnapshots);
      const notes = parseLeadNotes(`${s.notes ?? ""}\n${s.prospect?.notes ?? ""}`);
      const bd = (s.gtmScoreBreakdown ?? {}) as Record<string, unknown>;
      const videosPerWeek = typeof bd.videosPerWeek === "number" ? bd.videosPerWeek : null;
      const followers = s.prospect?.instagramFollowers ?? null;
      const result = scoreSalonFit({
        alreadyClient: false, // signed salons scored as if they were prospects
        isChainOrFranchise: s.prospect?.aiOwnership === "chain_or_franchise" || (s.prospect?.activeSites ?? 0) >= 5,
        name: s.name,
        metiers: s.metier,
        aiSpecialty: s.prospect?.aiSpecialty ?? null,
        bookingTool: s.bookingTool,
        arrondissement: s.arrondissement,
        instagramHandle: bd.sharedIgHandle ? null : s.instagram,
        igStatus: s.prospect?.igStatus ?? (s.instagram ? "CONFIRME" : "A_FAIRE"),
        instagramFollowers: bd.sharedIgHandle ? null : followers,
        hasPlanity: Boolean(s.prospect?.planityUrl) || notes.hasPlanityHint || Boolean(bd.hasPlanity),
        hasTreatwell: Boolean(s.prospect?.treatwellUrl) || notes.hasTreatwellHint || Boolean(bd.hasTreatwell),
        hasOtherBookingTool: ["BOOKSY", "FRESHA"].includes(s.bookingTool) || notes.hasOtherToolHint || Boolean(bd.hasOtherTool),
        googleRating: s.prospect?.googleRating ?? s.rating ?? null,
        googleReviewCount: s.prospect?.googleReviewCount ?? null,
        bookingReviewCount: s.prospect && s.prospect.reviewCount > 0 ? s.prospect.reviewCount : null,
        videosPerWeek,
        postsVideos: videosPerWeek != null ? videosPerWeek > 0 : Boolean(notes.tiktokHandle),
        staffCount: notes.staffCount ?? (typeof bd.staffCount === "number" ? bd.staffCount : null),
        bookingFriction: Boolean(bd.bookingFriction),
        hasUnreachableReview: Boolean(bd.hasUnreachableReview),
        isRecentOpening: Boolean(bd.isRecentOpening),
        hiringSignal: Boolean(bd.hiringSignal),
        threeMonthGrowthPct: growth.growthPct,
        postalCode: s.prospect?.postalCode ?? null,
        zone: s.prospect?.zone ?? null,
        address: s.address,
        isInboundLead: Boolean(s.priorityLabel?.includes("Lead entrant")),
      });
      return { signed: s.status === "SIGNE", score: result.score, priority: result.priority };
    });

    console.log(`Salons non archivés : ${rows.length}`);

    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.priority, (counts.get(r.priority) ?? 0) + 1);
    console.log("\nPar priorité :");
    for (const [priority, n] of [...counts.entries()].sort()) console.log(`  ${priority.padEnd(12)} ${n}`);

    const buckets = new Map<number, number>();
    for (const r of rows) if (r.score != null) buckets.set(Math.floor(r.score / 10) * 10, (buckets.get(Math.floor(r.score / 10) * 10) ?? 0) + 1);
    console.log("\nHistogramme du score :");
    for (let b = 0; b <= 100; b += 10) console.log(`  ${String(b).padStart(3)}-${String(Math.min(b + 9, 100)).padEnd(3)} ${"#".repeat(Math.ceil((buckets.get(b) ?? 0) / 5))} ${buckets.get(b) ?? 0}`);

    const signed = rows.filter((r) => r.signed);
    const inA = signed.filter((r) => r.priority === "A").length;
    const inAB = signed.filter((r) => r.priority === "A" || r.priority === "B").length;
    console.log(`\nSalons SIGNE : ${signed.length}`);
    console.log(`  en A   : ${inA} (${pct(inA, signed.length)})`);
    console.log(`  en A+B : ${inAB} (${pct(inAB, signed.length)})`);

    const scored = rows.filter((r): r is Scored & { score: number } => r.score != null);
    const auc = computeAuc(scored);
    console.log(`  AUC signé vs non signé : ${auc == null ? "n/a" : auc.toFixed(3)} (sur ${scored.length} salons scorés)`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
