/**
 * Idempotent backfill: extracts `UTM : source / medium / campaign` from
 * existing `Salon.notes` into the structured attribution columns for any row
 * where `acquisitionChannel` is still null.
 *
 * Usage: npx tsx scripts/backfill-attribution.ts
 */
import { prisma } from "../src/lib/db";
import { classifyAcquisition, parseUtmFromNotes } from "../src/lib/leads/attribution";

async function main() {
  const candidates = await prisma.salon.findMany({
    where: {
      acquisitionChannel: null,
      notes: { contains: "UTM :" },
    },
    select: { id: true, name: true, notes: true },
  });

  let updated = 0;
  for (const row of candidates) {
    const parsed = parseUtmFromNotes(row.notes);
    if (!parsed) continue;
    const classified = classifyAcquisition(parsed);
    if (!classified.acquisitionChannel) continue;

    await prisma.salon.update({
      where: { id: row.id },
      data: classified,
    });
    updated++;
    console.log(`[backfill] ${row.name} (${row.id}) -> ${classified.acquisitionChannel} (${classified.utmSource ?? ""}/${classified.utmMedium ?? ""}/${classified.utmCampaign ?? ""})`);
  }

  console.log(`Done: ${updated}/${candidates.length} salons backfilled.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
