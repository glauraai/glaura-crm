import { PrismaClient } from "@/generated/prisma/client";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { categorizeIgConversation, type WarmLeadCategory } from "@/lib/instagram-inbox/warm-leads";

function parseArgs(argv: string[]) {
  return {
    apply: argv.includes("--apply"),
    promoteWarm: !argv.includes("--link-only"),
  };
}

function slugifyHandle(handle: string, existingSlugs: Set<string>): string {
  const base = handle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "salon-ig";
  let slug = `ig-${base}`;
  let i = 2;
  while (existingSlugs.has(slug)) {
    slug = `ig-${base}-${i++}`;
  }
  existingSlugs.add(slug);
  return slug;
}

async function main() {
  const { apply, promoteWarm } = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();

  try {
    const [conversations, salons, prospects] = await Promise.all([
      prisma.instagramConversation.findMany({
        where: { channel: "instagram" },
        include: {
          messages: {
            where: { incoming: true },
            orderBy: { sentAt: "desc" },
            take: 8,
            select: { text: true },
          },
        },
        orderBy: { lastMessageAt: "desc" },
      }),
      prisma.salon.findMany({
        select: { id: true, name: true, slug: true, status: true, instagram: true, phone: true, contactEmail: true },
      }),
      prisma.prospect.findMany({
        where: { instagram: { not: null } },
        select: { id: true, name: true, status: true, instagram: true, phone: true, email: true, city: true, address: true, postalCode: true, salonId: true },
      }),
    ]);

    const existingSlugs = new Set(salons.map((s) => s.slug));
    const salonByIg = new Map<string, (typeof salons)[number]>();
    for (const s of salons) {
      const h = normalizeInstagramHandle(s.instagram);
      if (h && !salonByIg.has(h)) salonByIg.set(h, s);
    }
    const prospectByIg = new Map<string, (typeof prospects)[number]>();
    for (const p of prospects) {
      const h = normalizeInstagramHandle(p.instagram);
      if (h && !prospectByIg.has(h)) prospectByIg.set(h, p);
    }

    const counts = new Map<WarmLeadCategory, number>();
    let toLinkExisting = 0;
    let toPromoteNew = 0;
    let toQualify = 0;

    for (const convo of conversations) {
      const handle = normalizeInstagramHandle(convo.username);
      const matchedSalon = handle ? salonByIg.get(handle) ?? null : null;
      const matchedProspect = handle ? prospectByIg.get(handle) ?? null : null;
      const inboundTexts = convo.messages.map((m) => m.text);

      const result = categorizeIgConversation({
        username: handle,
        inboundTexts,
        existingQualification: convo.qualification,
        matchedSalonStatus: matchedSalon?.status ?? null,
        hasProSignal: Boolean(matchedSalon || matchedProspect),
      });

      counts.set(result.category, (counts.get(result.category) ?? 0) + 1);

      const shouldUpdateQual =
        result.suggestedQualification != null &&
        (!convo.qualification || convo.qualification === "A_RECONTACTER");
      if (shouldUpdateQual) toQualify++;

      // Case 1: Match to existing CRM Salon
      if (!convo.salonId && matchedSalon) {
        toLinkExisting++;
        if (apply) {
          await prisma.instagramConversation.update({
            where: { id: convo.id },
            data: {
              salonId: matchedSalon.id,
              ...(shouldUpdateQual ? { qualification: result.suggestedQualification, qualifiedAt: new Date(), qualificationSource: "warm_leads_sync" } : {}),
            },
          });
          if ((!matchedSalon.phone && result.extractedPhone) || (!matchedSalon.contactEmail && result.extractedEmail)) {
            await prisma.salon.update({
              where: { id: matchedSalon.id },
              data: {
                phone: matchedSalon.phone ?? result.extractedPhone,
                contactEmail: matchedSalon.contactEmail ?? result.extractedEmail,
              },
            });
          }
        }
        continue;
      }

      // Case 2: Promote unlinked CHAUD / TIEDE warm pro to Salon
      const isWarmPromotable =
        promoteWarm &&
        !convo.salonId &&
        !matchedSalon &&
        handle &&
        (result.category === "CHAUD_INTERET_FORT" || result.category === "TIEDE_INFO_PRIX");

      if (isWarmPromotable) {
        toPromoteNew++;
        if (apply) {
          const snippet = inboundTexts.slice(0, 3).join(" | ").slice(0, 500);
          const created = await prisma.salon.create({
            data: {
              name: matchedProspect?.name ?? `@${handle}`,
              slug: slugifyHandle(handle, existingSlugs),
              instagram: handle,
              phone: result.extractedPhone ?? matchedProspect?.phone ?? null,
              contactEmail: result.extractedEmail ?? matchedProspect?.email ?? null,
              address: matchedProspect?.address ?? null,
              status: "A_RELANCER",
              source: "IMPORT",
              sourceLabel: "Instagram DM (warm)",
              leadTemperature: result.category === "CHAUD_INTERET_FORT" ? "Chaud" : "Tiède",
              notes: `[IG DM warm · ${result.category}] ${snippet}`,
            },
          });
          salonByIg.set(handle, {
            id: created.id,
            name: created.name,
            slug: created.slug,
            status: created.status,
            instagram: created.instagram,
            phone: created.phone,
            contactEmail: created.contactEmail,
          });
          await prisma.instagramConversation.update({
            where: { id: convo.id },
            data: {
              salonId: created.id,
              ...(shouldUpdateQual ? { qualification: result.suggestedQualification, qualifiedAt: new Date(), qualificationSource: "warm_leads_sync" } : {}),
            },
          });
          if (matchedProspect && !matchedProspect.salonId && matchedProspect.status === "NOUVEAU") {
            await prisma.prospect.update({
              where: { id: matchedProspect.id },
              data: { salonId: created.id, status: "CONVERTI" },
            });
          }
        }
        continue;
      }

      // Case 3: Update qualification only if applicable
      if (apply && shouldUpdateQual) {
        await prisma.instagramConversation.update({
          where: { id: convo.id },
          data: {
            qualification: result.suggestedQualification,
            qualifiedAt: new Date(),
            qualificationSource: "warm_leads_sync",
          },
        });
      }
    }

    console.log(`Processed ${conversations.length} Instagram conversations:`);
    for (const [cat, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${cat.padEnd(25)} ${String(n).padStart(4)}`);
    }
    console.log(`\nActions (${apply ? "APPLIED" : "DRY RUN"}):`);
    console.log(`  link to existing Salon:        ${toLinkExisting}`);
    console.log(`  promote new warm IG Salon:     ${toPromoteNew}`);
    console.log(`  update IG qualification tag:   ${toQualify}`);
    if (!apply) console.log("\nRe-run with --apply to write changes (or --link-only --apply to only link existing salons).");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
