// KPIs, rolling average and table sorting for the Activité salons tab (port of salons_per_day_*.dart).
import type { SalonsPerDayReport } from "./remote-schemas";

type Salon = SalonsPerDayReport["salons"][number];
type Period = SalonsPerDayReport["months"][number];

/** Trailing average over [window] points; the first points use what exists. */
export function rollingAverage(values: number[], window = 7): number[] {
  const out: number[] = [];
  let sum = 0;
  values.forEach((v, i) => {
    sum += v;
    if (i >= window) sum -= values[i - window];
    out.push(sum / (i + 1 < window ? i + 1 : window));
  });
  return out;
}

const mean = (days: { salons: number }[]) => (days.length === 0 ? 0 : days.reduce((a, d) => a + d.salons, 0) / days.length);

export type SalonsKpis = {
  yesterday: SalonsPerDayReport["days"][number] | null;
  last7Avg: number;
  prev7Avg: number | null;
  avgDelta: number | null;
  thisMonth: Period | null;
  prevMonth: Period | null;
};

/** Distinct-salon counts only come from the server's `months`, never from adding daily counts. */
export function salonsKpis(report: SalonsPerDayReport): SalonsKpis {
  const days = report.days;
  const last7Avg = mean(days.slice(-7));
  const prev7Avg = days.length >= 14 ? mean(days.slice(-14, -7)) : null;
  return {
    yesterday: days.at(-1) ?? null,
    last7Avg,
    prev7Avg,
    avgDelta: prev7Avg === null ? null : last7Avg - prev7Avg,
    thisMonth: report.months.at(-1) ?? null,
    prevMonth: report.months.length >= 2 ? report.months.at(-2)! : null,
  };
}

/** Signed delta rounded first; "±0" when it rounds to zero. */
export function signed(v: number, digits = 0): string {
  const text = Math.abs(v).toFixed(digits);
  if (Number(text) === 0) return "±0";
  return `${v >= 0 ? "+" : "−"}${text}`;
}

export const SALON_SORTS = ["name", "bookings", "activeDays", "firstDay", "lastDay"] as const;
export type SalonSortKey = (typeof SALON_SORTS)[number];
export const isSalonSortKey = (v: string | undefined): v is SalonSortKey => (SALON_SORTS as readonly string[]).includes(v ?? "");

export function sortedSalons(salons: Salon[], sort: string | undefined, dir: "asc" | "desc", q?: string): Salon[] {
  const key: SalonSortKey = isSalonSortKey(sort) ? sort : "bookings";
  const term = q?.trim().toLowerCase() ?? "";
  const cmp = (a: Salon, b: Salon): number => {
    switch (key) {
      case "name": return a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "fr");
      case "bookings": return a.bookings - b.bookings;
      case "activeDays": return a.activeDays - b.activeDays;
      case "firstDay": return a.firstDay.localeCompare(b.firstDay);
      case "lastDay": return a.lastDay.localeCompare(b.lastDay);
    }
  };
  return salons.filter((s) => term === "" || s.name.toLowerCase().includes(term)).sort((a, b) => (dir === "asc" ? cmp(a, b) : cmp(b, a)));
}
