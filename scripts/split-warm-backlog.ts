import "dotenv/config";
import { PrismaClient } from "@/generated/prisma/client";
import { warmSalonWhere } from "@/lib/focus/warm";
import { planEvenSplit, type SplitPlan } from "@/lib/focus/split";

// Splits unassigned / orphaned warm salons evenly (count and fit quality) between two
// named reps. Dry run by default; pass --apply to write.
// Usage: tsx scripts/split-warm-backlog.ts --reps a@x.com,b@x.com [--include-low-fit=false] [--apply]

const BATCH_SIZE = 100;
const EXCLUDED_PRIORITIES = ["CHAINE", "HORS_CIBLE", "EXCLU"];
const LOW_FIT_PRIORITIES = ["C", "A_QUALIFIER"];
const CLOSED_STAGES = ["SIGNE", "ENCAISSE", "PERDU"] as const;
const NOTE = "Réattribué (répartition backlog chaud)";

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  let reps: string[] = [];
  let apply = false;
  let includeLowFit = true;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--reps" && argv[i + 1]) reps = argv[++i].split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    else if (a === "--apply") apply = true;
    else if (a.startsWith("--include-low-fit=")) includeLowFit = a.split("=")[1] !== "false";
  }
  if (reps.length < 2 || new Set(reps).size !== reps.length) {
    fail("Usage: tsx scripts/split-warm-backlog.ts --reps <email1>,<email2> [--include-low-fit=false] [--apply]");
  }
  return { reps, apply, includeLowFit };
}

function printPlan(plan: SplitPlan, emails: Record<string, string>) {
  for (const [id, s] of Object.entries(plan.summary)) {
    console.log(`Rep ${emails[id]}: count=${s.count} scoreSum=${s.scoreSum} byPriority=${JSON.stringify(s.countByPriority)}`);
  }
}

async function main() {
  const { reps, apply, includeLowFit } = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({
      where: { email: { in: reps }, active: true, role: "COMMERCIAL" },
      select: { id: true, email: true },
    });
    const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
    const missing = reps.filter((e) => !byEmail.has(e));
    if (missing.length) fail(`Not active COMMERCIAL users: ${missing.join(", ")}`);
    const repIds = reps.map((e) => byEmail.get(e) as string);
    const emails = Object.fromEntries(repIds.map((id, i) => [id, reps[i]]));

    const excluded = includeLowFit ? EXCLUDED_PRIORITIES : [...EXCLUDED_PRIORITIES, ...LOW_FIT_PRIORITIES];
    const salons = await prisma.salon.findMany({
      where: {
        AND: [
          warmSalonWhere(),
          { OR: [{ assignedToId: null }, { assignedTo: { active: false } }] },
          { OR: [{ gtmPriority: null }, { gtmPriority: { notIn: excluded } }] },
        ],
      },
      select: { id: true, gtmPriority: true, gtmScore: true },
    });

    const plan = planEvenSplit(salons, repIds);
    const byPriority: Record<string, number> = {};
    for (const s of salons) byPriority[s.gtmPriority ?? "NONE"] = (byPriority[s.gtmPriority ?? "NONE"] ?? 0) + 1;
    const scoreById = new Map(salons.map((s) => [s.id, s]));

    console.log(`${apply ? "[APPLY]" : "[DRY RUN]"} candidates=${salons.length} includeLowFit=${includeLowFit}`);
    console.log(`By priority: ${JSON.stringify(byPriority)}`);
    printPlan(plan, emails);
    console.log("First 20 planned assignments:");
    for (const a of plan.assignments.slice(0, 20)) {
      const s = scoreById.get(a.salonId);
      console.log(`  ${a.salonId} ${s?.gtmPriority ?? "NONE"} score=${s?.gtmScore ?? "-"} -> ${emails[a.toUserId]}`);
    }
    if (!apply) {
      console.log("Dry run only. Re-run with --apply to write.");
      return;
    }

    let salonsUpdated = 0;
    let oppsUpdated = 0;
    for (let i = 0; i < plan.assignments.length; i += BATCH_SIZE) {
      const batch = plan.assignments.slice(i, i + BATCH_SIZE);
      const counts = await prisma.$transaction(async (tx) => {
        let s = 0;
        let o = 0;
        for (const { salonId, toUserId } of batch) {
          // Re-check inside the transaction so a concurrent assignment is never overwritten.
          const res = await tx.salon.updateMany({
            where: { id: salonId, OR: [{ assignedToId: null }, { assignedTo: { active: false } }] },
            data: { assignedToId: toUserId },
          });
          if (res.count === 0) continue;
          s += 1;
          const opps = await tx.opportunity.updateMany({
            where: {
              salonId,
              stage: { notIn: [...CLOSED_STAGES] },
              OR: [{ ownerId: null }, { owner: { active: false } }],
            },
            data: { ownerId: toUserId },
          });
          o += opps.count;
          await tx.activity.create({
            data: { salonId, userId: toUserId, type: "NOTE", source: "SYSTEM", notes: NOTE },
          });
        }
        return { s, o };
      });
      salonsUpdated += counts.s;
      oppsUpdated += counts.o;
      console.log(`Progress: ${Math.min(i + BATCH_SIZE, plan.assignments.length)}/${plan.assignments.length}`);
    }
    console.log(`Done. salonsReassigned=${salonsUpdated} opportunitiesReowned=${oppsUpdated}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
