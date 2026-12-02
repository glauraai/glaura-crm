import { compareByFit } from "@/lib/gtm/fit-priority";

export type SplitSalon = {
  id: string;
  gtmPriority?: string | null;
  gtmScore?: number | null;
};

export type SplitAssignment = { salonId: string; toUserId: string };

export type RepSummary = {
  count: number;
  scoreSum: number;
  countByPriority: Record<string, number>;
};

export type SplitPlan = {
  assignments: SplitAssignment[];
  summary: Record<string, RepSummary>;
};

// Ranks salons by fit, then deals them out in a snake draft (A,B,B,A,A,B,...)
// so every rep gets the same number of accounts (±1) and a near-equal score sum.
export function planEvenSplit(salons: readonly SplitSalon[], repIds: readonly string[]): SplitPlan {
  if (repIds.length < 1) throw new Error("planEvenSplit needs at least one rep");

  const ranked = [...salons].sort((a, b) => compareByFit(a, b) || a.id.localeCompare(b.id));
  const summary: Record<string, RepSummary> = Object.fromEntries(
    repIds.map((id) => [id, { count: 0, scoreSum: 0, countByPriority: {} }]),
  );
  const n = repIds.length;

  const assignments = ranked.map((salon, i) => {
    const round = Math.floor(i / n);
    const pos = i % n;
    const toUserId = repIds[round % 2 === 0 ? pos : n - 1 - pos];
    const s = summary[toUserId];
    const key = salon.gtmPriority ?? "NONE";
    s.count += 1;
    s.scoreSum += salon.gtmScore ?? 0;
    s.countByPriority[key] = (s.countByPriority[key] ?? 0) + 1;
    return { salonId: salon.id, toUserId };
  });

  return { assignments, summary };
}
