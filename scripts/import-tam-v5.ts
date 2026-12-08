import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@/generated/prisma/client";
import { matchCrmSalon, normalizeBookingUrl } from "@/lib/prospection/match";
import {
  buildClosedUpdate,
  buildExistingProspectIndex,
  matchExistingProspect,
  mergeZoneClientIntoTam,
  normalizeAddressKey,
  parseTamV5Dataset,
  parseZoneClientCsv,
  TAM_TIERS,
  type ExistingProspectLite,
  type TamEstablishmentRow,
  type ZoneClientRow,
} from "@/lib/prospection/tam-v5";
import { tierForProspect } from "@/lib/prospection/tier";
import { loadCrmIndex } from "@/lib/prospection/upsert";

function parseArgs(argv: string[]) {
  let dir = "";
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir" && argv[i + 1]) dir = argv[++i];
    else if (argv[i] === "--apply") apply = true;
  }
  if (!dir) {
    console.error("Usage: tsx scripts/import-tam-v5.ts --dir <tam-csv-dir> [--apply]");
    process.exit(1);
  }
  return { dir, apply };
}

function findLatest(dir: string, prefix: string): string | null {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(".csv"))
    .sort();
  return files.length ? join(dir, files[files.length - 1]) : null;
}

function claimUniqueUrl(url: string | null, used: Set<string>, currentUrl?: string | null): string | null {
  if (!url) return null;
  if (currentUrl && currentUrl === url) return url;
  if (used.has(url)) return null;
  used.add(url);
  return url;
}

async function main() {
  const { dir, apply } = parseArgs(process.argv.slice(2));
  const scoresPath = findLatest(dir, "glaura_salons_IDF_scores_v5_");
  if (!scoresPath) {
    console.error(`No glaura_salons_IDF_scores_v5_*.csv found in ${dir}`);
    process.exit(1);
  }
  const prospectionPath = findLatest(dir, "prospection_S_a_D_IDF_");
  const salonsSPath = findLatest(dir, "salons_comptes_S_IDF_");
  const fermesPath = findLatest(dir, "etablissements_fermes_IDF_");
  const zoneClientPath = findLatest(dir, "zone_client_merged");

  console.log("Reading TAM v5 CSVs:");
  console.log("  scores:     ", scoresPath);
  console.log("  prospection:", prospectionPath ?? "(none)");
  console.log("  salons S:   ", salonsSPath ?? "(none)");
  console.log("  fermes:     ", fermesPath ?? "(none)");
  console.log("  zone client:", zoneClientPath ?? "(none)");

  const dataset = parseTamV5Dataset({
    scoresCsv: readFileSync(scoresPath, "utf8"),
    prospectionCsv: prospectionPath ? readFileSync(prospectionPath, "utf8") : undefined,
    salonsSCsv: salonsSPath ? readFileSync(salonsSPath, "utf8") : undefined,
    fermesCsv: fermesPath ? readFileSync(fermesPath, "utf8") : undefined,
  });

  let extraZoneRows: ZoneClientRow[] = [];
  if (zoneClientPath) {
    const zoneRows = parseZoneClientCsv(readFileSync(zoneClientPath, "utf8"));
    const merged = mergeZoneClientIntoTam(dataset.establishments, zoneRows);
    extraZoneRows = merged.extraRows;
    console.log(
      `\nZone Client merge (${zoneRows.length} rows): enriched ${merged.enrichedCount} TAM v5 rows, ${extraZoneRows.length} actionable extra salons queued.`,
    );
  }

  const byTier = new Map<string, { rows: number; heads: number }>();
  for (const tier of TAM_TIERS) byTier.set(tier, { rows: 0, heads: 0 });
  for (const row of dataset.establishments) {
    const stat = byTier.get(row.tamTier)!;
    stat.rows++;
    if (row.isAccountHead) stat.heads++;
  }
  console.log(`\nParsed ${dataset.establishments.length} S-D establishments (skipped ${dataset.skippedASourcer} À sourcer, ${dataset.closedRows.length} closed):`);
  for (const [tier, stat] of byTier) {
    console.log(`  ${tier.padEnd(12)} ${String(stat.rows).padStart(5)} establishments | ${String(stat.heads).padStart(5)} account heads`);
  }

  let prisma: PrismaClient | null = null;
  let existingRows: ExistingProspectLite[] = [];
  try {
    prisma = new PrismaClient();
    existingRows = await prisma.prospect.findMany({
      select: {
        id: true, name: true, postalCode: true, address: true, siren: true, siret: true,
        sourceUrl: true, planityUrl: true, treatwellUrl: true, status: true, phone: true,
        email: true, contactName: true, instagram: true, instagramFollowers: true,
        reviewCount: true, notes: true, metiers: true,
      },
    });
  } catch (err) {
    if (apply) throw err;
    console.log(`\n[DRY RUN] Database not reachable (${err instanceof Error ? err.message : String(err)}). Parsed CSV validation complete.`);
    return;
  }

  try {
    const index = buildExistingProspectIndex(existingRows);
    const usedSourceUrls = new Set(existingRows.map((r) => r.sourceUrl));
    const usedPlanityUrls = new Set(existingRows.flatMap((r) => (r.planityUrl ? [r.planityUrl] : [])));
    const usedTreatwellUrls = new Set(existingRows.flatMap((r) => (r.treatwellUrl ? [r.treatwellUrl] : [])));

    const toUpdate: { existing: ExistingProspectLite; row: TamEstablishmentRow }[] = [];
    const toCreate: TamEstablishmentRow[] = [];
    const matchedIds = new Set<string>();

    for (const row of dataset.establishments) {
      const match = matchExistingProspect(row, index);
      if (match && !matchedIds.has(match.id)) {
        matchedIds.add(match.id);
        toUpdate.push({ existing: match, row });
      } else {
        toCreate.push(row);
      }
    }

    // Match closed establishments against existing prospects
    const closedMatches: { existing: ExistingProspectLite; motif: string; source: string }[] = [];
    const closedSeen = new Set<string>();
    for (const c of dataset.closedRows) {
      let match = c.siret ? index.bySiret.get(c.siret) : undefined;
      if (!match && c.siren) {
        const ak = normalizeAddressKey(c.address, c.postalCode);
        if (ak) match = index.bySirenAddr.get(`${c.siren}|${ak}`);
      }
      if (match && !closedSeen.has(match.id)) {
        closedSeen.add(match.id);
        closedMatches.push({ existing: match, motif: c.motif, source: c.source });
      }
    }

    const closedNouveau = closedMatches.filter((m) => m.existing.status === "NOUVEAU").length;
    const closedProtected = closedMatches.length - closedNouveau;

    const zoneToUpdate: { existing: ExistingProspectLite; row: ZoneClientRow }[] = [];
    const zoneToCreate: ZoneClientRow[] = [];
    for (const z of extraZoneRows) {
      const match = matchExistingProspect(
        {
          siret: null,
          siren: null,
          name: z.name,
          postalCode: z.postalCode,
          address: z.address,
          planityUrl: z.planityUrl,
          treatwellUrl: z.treatwellUrl,
          sourceUrl: z.sourceUrl,
        },
        index,
      );
      if (match && !matchedIds.has(match.id)) {
        matchedIds.add(match.id);
        zoneToUpdate.push({ existing: match, row: z });
      } else if (!match) {
        zoneToCreate.push(z);
      }
    }

    console.log(`\nCRM DB comparison (${existingRows.length} existing prospects):`);
    console.log(`  TAM v5 would update existing: ${toUpdate.length}`);
    console.log(`  TAM v5 would create new:      ${toCreate.length}`);
    console.log(`  Zone extra would update:      ${zoneToUpdate.length}`);
    console.log(`  Zone extra would create new:  ${zoneToCreate.length}`);
    console.log(`  closed matches:               ${closedMatches.length} (${closedNouveau} NOUVEAU -> ECARTE, ${closedProtected} active/assigned protected)`);

    if (!apply) {
      console.log("\n[DRY RUN] No changes written. Re-run with --apply to commit.");
      return;
    }

    const crmIndex = await loadCrmIndex();
    const now = new Date();
    const chunkSize = 100;

    // 1. Update matched existing prospects
    for (let i = 0; i < toUpdate.length; i += chunkSize) {
      const chunk = toUpdate.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map(({ existing, row }) => {
          const nextPlanity = existing.planityUrl ?? claimUniqueUrl(row.planityUrl, usedPlanityUrls, existing.planityUrl);
          const nextTreatwell = existing.treatwellUrl ?? claimUniqueUrl(row.treatwellUrl, usedTreatwellUrls, existing.treatwellUrl);
          return prisma!.prospect.update({
            where: { id: existing.id },
            data: {
              accountKey: row.accountKey,
              accountName: row.accountName,
              isAccountHead: row.isAccountHead,
              tamTier: row.tamTier,
              tamRank: row.tamRank,
              tamFitScore: row.tamFitScore,
              tamPriority: row.tamPriority,
              tamMrrEur: row.tamMrrEur,
              tamTargetOffer: row.tamTargetOffer,
              practitionerCount: row.practitionerCount,
              activeSites: row.activeSites,
              siren: existing.siren ?? row.siren,
              siret: existing.siret ?? row.siret,
              legalEntity: row.legalEntity ?? undefined,
              phone: existing.phone ?? row.phone,
              email: existing.email ?? row.email,
              contactName: existing.contactName ?? row.contactName,
              instagram: existing.instagram ?? row.instagram,
              instagramFollowers: existing.instagramFollowers ?? row.instagramFollowers,
              planityUrl: nextPlanity,
              treatwellUrl: nextTreatwell,
              dualPlatformCheckedAt: row.isDualPlatform ? now : undefined,
              reviewCount: Math.max(existing.reviewCount, row.reviewCount),
              rating: row.rating ?? undefined,
              revenueEur: row.revenueEur ?? undefined,
              revenueYear: row.revenueYear ?? undefined,
              zone: row.zone ?? undefined,
              metiers: [...new Set([...existing.metiers, ...row.metiers])],
              lastSeenAt: now,
            },
          });
        }),
      );
      if ((i + chunk.length) % 500 === 0 || i + chunk.length === toUpdate.length) {
        console.log(`Updated ${i + chunk.length}/${toUpdate.length} existing prospects`);
      }
    }

    // 2. Create new prospects
    for (let i = 0; i < toCreate.length; i += chunkSize) {
      const chunk = toCreate.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map((row, offset) => {
          let sourceUrl = row.sourceUrl;
          if (usedSourceUrls.has(sourceUrl)) {
            sourceUrl = `tam-v5://${row.accountKey}/${row.siret ?? `${i + offset}`}`;
          }
          usedSourceUrls.add(sourceUrl);
          const planityUrl = claimUniqueUrl(row.planityUrl, usedPlanityUrls);
          const treatwellUrl = claimUniqueUrl(row.treatwellUrl, usedTreatwellUrls);
          const matchedSalonId = matchCrmSalon(
            {
              name: row.name,
              postalCode: row.postalCode,
              sourceUrl: normalizeBookingUrl(planityUrl ?? treatwellUrl ?? sourceUrl) ?? sourceUrl,
            },
            crmIndex,
          );
          return prisma!.prospect.create({
            data: {
              name: row.name,
              zone: row.zone,
              metiers: row.metiers,
              address: row.address,
              postalCode: row.postalCode,
              city: row.city,
              source: "IMPORT",
              sourceUrl,
              planityUrl,
              treatwellUrl,
              dualPlatformCheckedAt: row.isDualPlatform ? now : null,
              rating: row.rating,
              reviewCount: row.reviewCount,
              instagram: row.instagram,
              instagramFollowers: row.instagramFollowers,
              igStatus: row.instagram ? "CONFIRME" : "A_FAIRE",
              tier: tierForProspect({ instagramFollowers: row.instagramFollowers }),
              legalEntity: row.legalEntity,
              siren: row.siren,
              siret: row.siret,
              activeSites: row.activeSites,
              companyMatchStatus: row.siren ? "VERIFIED" : null,
              revenueEur: row.revenueEur,
              revenueYear: row.revenueYear,
              revenueStatus: row.revenueEur != null ? "PUBLISHED" : null,
              phone: row.phone,
              email: row.email,
              contactName: row.contactName,
              notes: row.notes,
              status: matchedSalonId ? "DEJA_CRM" : "NOUVEAU",
              matchedSalonId,
              accountKey: row.accountKey,
              accountName: row.accountName,
              isAccountHead: row.isAccountHead,
              tamTier: row.tamTier,
              tamRank: row.tamRank,
              tamFitScore: row.tamFitScore,
              tamPriority: row.tamPriority,
              tamMrrEur: row.tamMrrEur,
              tamTargetOffer: row.tamTargetOffer,
              practitionerCount: row.practitionerCount,
              firstSeenAt: now,
              lastSeenAt: now,
            },
          });
        }),
      );
      if ((i + chunk.length) % 500 === 0 || i + chunk.length === toCreate.length) {
        console.log(`Created ${i + chunk.length}/${toCreate.length} new prospects`);
      }
    }

    // 3. Upsert actionable extra Zone Client salons
    for (let i = 0; i < zoneToUpdate.length; i += chunkSize) {
      const chunk = zoneToUpdate.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map(({ existing, row }) =>
          prisma!.prospect.update({
            where: { id: existing.id },
            data: {
              phone: existing.phone ?? row.phone,
              email: existing.email ?? row.email,
              contactName: existing.contactName ?? row.contactName,
              instagram: existing.instagram ?? row.instagram,
              planityUrl: existing.planityUrl ?? claimUniqueUrl(row.planityUrl, usedPlanityUrls, existing.planityUrl),
              treatwellUrl: existing.treatwellUrl ?? claimUniqueUrl(row.treatwellUrl, usedTreatwellUrls, existing.treatwellUrl),
              zone: row.zone ?? undefined,
              notes: existing.notes ?? row.notes,
              metiers: [...new Set([...existing.metiers, ...row.metiers])],
              lastSeenAt: now,
            },
          }),
        ),
      );
    }
    for (let i = 0; i < zoneToCreate.length; i += chunkSize) {
      const chunk = zoneToCreate.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map((row, offset) => {
          let sourceUrl = row.sourceUrl;
          if (usedSourceUrls.has(sourceUrl)) {
            sourceUrl = `zone-client://${row.postalCode}/${i + offset}`;
          }
          usedSourceUrls.add(sourceUrl);
          const planityUrl = claimUniqueUrl(row.planityUrl, usedPlanityUrls);
          const treatwellUrl = claimUniqueUrl(row.treatwellUrl, usedTreatwellUrls);
          const matchedSalonId = matchCrmSalon(
            {
              name: row.name,
              postalCode: row.postalCode,
              sourceUrl: normalizeBookingUrl(planityUrl ?? treatwellUrl ?? sourceUrl) ?? sourceUrl,
            },
            crmIndex,
          );
          return prisma!.prospect.create({
            data: {
              name: row.name,
              zone: row.zone,
              metiers: row.metiers,
              address: row.address,
              postalCode: row.postalCode,
              city: row.city,
              source: "IMPORT",
              sourceUrl,
              planityUrl,
              treatwellUrl,
              website: row.website,
              rating: row.rating,
              reviewCount: row.reviewCount,
              instagram: row.instagram,
              igStatus: row.instagram ? "CONFIRME" : "A_FAIRE",
              tier: tierForProspect({ instagramFollowers: null }),
              phone: row.phone,
              email: row.email,
              contactName: row.contactName,
              notes: row.notes,
              status: matchedSalonId ? "DEJA_CRM" : "NOUVEAU",
              matchedSalonId,
              firstSeenAt: now,
              lastSeenAt: now,
            },
          });
        }),
      );
      if ((i + chunk.length) % 500 === 0 || i + chunk.length === zoneToCreate.length) {
        console.log(`Created ${i + chunk.length}/${zoneToCreate.length} extra Zone Client prospects`);
      }
    }

    // 4. Flag / discard closed establishments
    for (let i = 0; i < closedMatches.length; i += chunkSize) {
      const chunk = closedMatches.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map(({ existing, motif, source }) =>
          prisma!.prospect.update({
            where: { id: existing.id },
            data: buildClosedUpdate(existing, { motif, source }),
          }),
        ),
      );
    }

    console.log(`\nDone. Updated=${toUpdate.length}, Created=${toCreate.length}, ClosedFlagged=${closedMatches.length}.`);
  } finally {
    await prisma?.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
