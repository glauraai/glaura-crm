import { warmSalonWhere } from "./warm";
import { MONTHLY_NEW_CONTACT_TARGET, MONTHLY_R1_TARGET, MONTHLY_SIGNATURE_TARGET } from "./config";

// Weekly/monthly scorecard per commercial: volume (contacts, R1, signatures) and
// whether the effort goes to the best accounts. Aggregation is pure; getScorecards
// does the queries.

const REP_WORK_TYPES = ["APPEL", "VISITE", "VISIO", "DEMO", "RELANCE", "EMAIL"] as const;
const BEST_PRIORITIES = ["A", "B"];
const AMBER_RATIO = 0.8;

export type PaceStatus = "green" | "amber" | "red";
export type Period = { from: Date; to: Date }; // [from, to)

export type ScorecardActivity = {
  userId: string | null;
  salonId: string;
  type: string;
  source: string | null;
  createdAt: Date;
  gtmPriority: string | null;
};
export type ScorecardTransition = { toStage: string; changedById: string | null; createdAt: Date };
export type ScorecardSigned = { salonId: string; repId: string | null; signedAt: Date };

export type RepScorecard = {
  userId: string;
  newContacts: number;
  r1Booked: number;
  r1Done: number;
  signed: number;
  focusSharePct: number;
  bestAccountSharePct: number;
  expected: { newContacts: number; r1: number; signatures: number };
  projectedSignatures: number;
  onTrack: boolean;
  newContactsStatus: PaceStatus;
  r1Status: PaceStatus;
  signaturesStatus: PaceStatus;
  focusStatus: PaceStatus;
};

export function countWorkingDays(from: Date, to: Date): number {
  let n = 0;
  const day0 = (x: Date) => Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
  const end = day0(to);
  const cur = new Date(day0(from));
  while (cur.getTime() < end) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) n += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return n;
}

export function paceStatus(actual: number, expected: number): PaceStatus {
  if (expected <= 0) return "green";
  const ratio = actual / expected;
  if (ratio >= 1) return "green";
  return ratio >= AMBER_RATIO ? "amber" : "red";
}

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));
const inPeriod = (d: Date, p: Period) => d >= p.from && d < p.to;

export function computeRepScorecard(input: {
  activities: ScorecardActivity[];
  transitions: ScorecardTransition[];
  signedSalons: ScorecardSigned[];
  focusSalonIds: Record<string, readonly string[]>;
  period: Period;
  now: Date;
  repIds: string[];
  priorContacts?: { userId: string; salonId: string }[];
}): RepScorecard[] {
  const { period, now } = input;
  const monthStart = new Date(Date.UTC(period.from.getUTCFullYear(), period.from.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(period.from.getUTCFullYear(), period.from.getUTCMonth() + 1, 1));
  const monthDays = countWorkingDays(monthStart, monthEnd);
  const effectiveEnd = now < period.to ? now : period.to;
  const periodDays = countWorkingDays(period.from, period.to);
  // Elapsed days include the current day, so a Friday-evening read still counts it.
  const elapsedEnd = new Date(effectiveEnd.getTime() + 24 * 3600 * 1000);
  const cappedEnd = elapsedEnd < period.to ? elapsedEnd : period.to;
  const elapsedDays = Math.max(1, countWorkingDays(period.from, cappedEnd));
  const periodShare = Math.min(1, (periodDays === 0 ? elapsedDays : Math.min(periodDays, elapsedDays)) / monthDays);

  return input.repIds.map((repId) => {
    const work = input.activities.filter(
      (a) =>
        a.userId === repId &&
        a.source !== "SYSTEM" &&
        (REP_WORK_TYPES as readonly string[]).includes(a.type) &&
        inPeriod(a.createdAt, period),
    );
    const prior = new Set((input.priorContacts ?? []).filter((c) => c.userId === repId).map((c) => c.salonId));
    const newContacts = new Set(work.map((a) => a.salonId).filter((id) => !prior.has(id))).size;

    const tr = input.transitions.filter((t) => t.changedById === repId && inPeriod(t.createdAt, period));
    const r1Booked = tr.filter((t) => t.toStage === "R1_PROGRAMME").length;
    const r1Done = tr.filter((t) => t.toStage === "R1_EFFECTUE").length;
    const signed = new Set(
      input.signedSalons.filter((s) => s.repId === repId && inPeriod(s.signedAt, period)).map((s) => s.salonId),
    ).size;

    const focus = new Set(input.focusSalonIds[repId] ?? []);
    const best = work.filter((a) => a.gtmPriority && BEST_PRIORITIES.includes(a.gtmPriority)).length;
    const inFocus = work.filter((a) => focus.has(a.salonId) || (a.gtmPriority && BEST_PRIORITIES.includes(a.gtmPriority))).length;

    const expected = {
      newContacts: MONTHLY_NEW_CONTACT_TARGET * periodShare,
      r1: MONTHLY_R1_TARGET * periodShare,
      signatures: MONTHLY_SIGNATURE_TARGET.min * periodShare,
    };
    const projectedSignatures = (signed / elapsedDays) * monthDays;
    const signaturesStatus = paceStatus(signed, expected.signatures);
    const focusSharePct = pct(inFocus, work.length);
    return {
      userId: repId,
      newContacts,
      r1Booked,
      r1Done,
      signed,
      focusSharePct,
      bestAccountSharePct: pct(best, work.length),
      expected,
      projectedSignatures,
      onTrack: signaturesStatus === "green",
      newContactsStatus: paceStatus(newContacts, expected.newContacts),
      r1Status: paceStatus(r1Done, expected.r1),
      signaturesStatus,
      focusStatus: paceStatus(focusSharePct, 70),
    };
  });
}

export type RepScorecardRow = RepScorecard & { name: string };

export async function getScorecards(period: Period, now = new Date()): Promise<RepScorecardRow[]> {
  const { prisma } = await import("@/lib/db"); // lazy: keeps the pure aggregation importable without a Prisma client
  const reps = await prisma.user.findMany({
    where: { role: "COMMERCIAL", active: true },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
  const repIds = reps.map((r) => r.id);
  if (repIds.length === 0) return [];

  const [activities, prior, transitions, signedSalons, signedOpps, focusSalons] = await Promise.all([
    prisma.activity.findMany({
      where: {
        userId: { in: repIds },
        createdAt: { gte: period.from, lt: period.to },
        type: { in: [...REP_WORK_TYPES] },
        NOT: { source: "SYSTEM" },
      },
      select: { userId: true, salonId: true, type: true, source: true, createdAt: true, salon: { select: { gtmPriority: true } } },
    }),
    prisma.activity.findMany({
      where: { userId: { in: repIds }, createdAt: { lt: period.from }, type: { in: [...REP_WORK_TYPES] }, NOT: { source: "SYSTEM" } },
      select: { userId: true, salonId: true },
      distinct: ["userId", "salonId"],
    }),
    prisma.stageTransition.findMany({
      where: { changedById: { in: repIds }, createdAt: { gte: period.from, lt: period.to }, toStage: { in: ["R1_PROGRAMME", "R1_EFFECTUE"] } },
      select: { toStage: true, changedById: true, createdAt: true },
    }),
    prisma.salon.findMany({
      where: { assignedToId: { in: repIds }, signedAt: { gte: period.from, lt: period.to } },
      select: { id: true, assignedToId: true, signedAt: true },
    }),
    prisma.opportunity.findMany({
      where: { ownerId: { in: repIds }, signedAt: { gte: period.from, lt: period.to } },
      select: { salonId: true, ownerId: true, signedAt: true },
    }),
    prisma.salon.findMany({
      where: { assignedToId: { in: repIds }, OR: [warmSalonWhere(), { gtmPriority: { in: BEST_PRIORITIES } }], archivedAt: null },
      select: { id: true, assignedToId: true },
    }),
  ]);

  const focusSalonIds: Record<string, string[]> = {};
  for (const s of focusSalons) if (s.assignedToId) (focusSalonIds[s.assignedToId] ??= []).push(s.id);

  const signed: ScorecardSigned[] = [
    ...signedSalons.flatMap((s) => (s.signedAt ? [{ salonId: s.id, repId: s.assignedToId, signedAt: s.signedAt }] : [])),
    ...signedOpps.flatMap((o) => (o.signedAt ? [{ salonId: o.salonId, repId: o.ownerId, signedAt: o.signedAt }] : [])),
  ];

  const cards = computeRepScorecard({
    activities: activities.map((a) => ({ ...a, gtmPriority: a.salon.gtmPriority })),
    transitions,
    signedSalons: signed,
    focusSalonIds,
    period,
    now,
    repIds,
    priorContacts: prior.flatMap((p) => (p.userId ? [{ userId: p.userId, salonId: p.salonId }] : [])),
  });
  return cards.map((c) => {
    const rep = reps.find((r) => r.id === c.userId)!;
    return { ...c, name: rep.name ?? rep.email };
  });
}
