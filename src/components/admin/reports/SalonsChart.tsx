import { rollingAverage } from "@/lib/admin/reports/salons-logic";
import type { SalonsPerDayReport } from "@/lib/admin/reports/remote-schemas";
import { dayShort, monthLong, monthShort } from "@/lib/admin/reports/format";
import { BarChart, ChartLegend, type Point } from "./charts";
import { Chip, Panel } from "./ui";

export type ChartMetric = "salons" | "bookings";
export type Granularity = "day" | "week" | "month";
const GRANS: [Granularity, string][] = [["day", "Jour"], ["week", "Semaine"], ["month", "Mois"]];
const METRIC_TITLE: Record<ChartMetric, string> = { salons: "Salons distincts avec réservations", bookings: "Réservations créées" };

function build(report: SalonsPerDayReport, metric: ChartMetric, gran: Granularity): { points: Point[]; average?: number[] } {
  const unit = metric === "salons" ? "salons" : "réservations";
  if (gran === "day") {
    const values = report.days.map((d) => d[metric]);
    return {
      points: report.days.map((d, i) => ({
        label: d.day.slice(8, 10) === "01" ? monthShort(d.day) : dayShort(d.day),
        tooltip: `${dayShort(d.day)} ${d.day.slice(0, 4)}\n${d.salons} salons · ${d.bookings} réservations`, value: values[i],
      })),
      average: rollingAverage(values),
    };
  }
  const rows = gran === "week" ? report.weeks.map((w) => ({ key: w.week, ...w })) : report.months.map((m) => ({ key: m.month, ...m }));
  return {
    points: rows.map((p) => ({
      label: gran === "month" ? monthShort(`${p.key}-01`) : dayShort(p.key),
      tooltip: `${gran === "month" ? monthLong(`${p.key}-01`) : `Semaine du ${dayShort(p.key)}`}${p.partial ? ` (en cours, ${p.days} jours)` : ""}\n${p.salons} salons · ${p.bookings} réservations (${unit} affichées : ${p[metric]})`,
      value: p[metric], partial: p.partial,
    })),
  };
}

/** Day/week/month chart of the Salons-activity report. [hrefFor] builds the link of each granularity chip. */
export function SalonsChartCard({ report, metric, gran, hrefFor }: { report: SalonsPerDayReport; metric: ChartMetric; gran: Granularity; hrefFor: (g: Granularity) => string }) {
  const { points, average } = build(report, metric, gran);
  return (
    <Panel className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-950">{METRIC_TITLE[metric]}</h3>
        <div className="flex gap-2">{GRANS.map(([g, label]) => <Chip key={g} href={hrefFor(g)} active={gran === g}>{label}</Chip>)}</div>
      </div>
      <BarChart points={points} average={average} title={`${METRIC_TITLE[metric]} par ${gran === "day" ? "jour" : gran === "week" ? "semaine" : "mois"}`} />
      {gran === "day" ? <ChartLegend average /> : <p className="text-xs text-slate-500">Les barres claires correspondent à une période en cours.</p>}
    </Panel>
  );
}
