import { loadSalonsPerDay } from "@/lib/admin/reports/loaders";
import { dayFr, dayShort, decimal1, monthLong, monthShort } from "@/lib/admin/reports/format";
import { reportHref } from "@/lib/admin/reports/href";
import { isSalonSortKey, salonsKpis, signed, sortedSalons } from "@/lib/admin/reports/salons-logic";
import type { ReportParams } from "@/lib/admin/reports/search-params";
import { formatCount } from "@/lib/admin/dashboard-format";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { SalonsChartCard } from "./SalonsChart";
import { buttonClass, ErrorNote, inputClass, KpiCard, KpiGrid, Panel, Th } from "./ui";

const COLUMNS: [string, string, boolean][] = [["name", "Salon", false], ["bookings", "Réservations", true], ["activeDays", "Jours actifs", true], ["firstDay", "Premier jour", false], ["lastDay", "Dernier jour", false]];

export async function SalonsView({ params }: { params: ReportParams }) {
  const res = await loadSalonsPerDay();
  if (!res.ok) return <ErrorNote message={res.error} />;
  const report = res.data;
  const k = salonsKpis(report);
  const sort = isSalonSortKey(params.tri) ? params.tri : "bookings";
  const keep = { tab: "activite", gran: params.gran === "day" ? undefined : params.gran, q: params.q };
  const sortHref = (key: string) => reportHref({ ...keep, tri: key === "bookings" && params.dir === "desc" && sort !== "bookings" ? undefined : key, dir: key === sort ? (params.dir === "desc" ? "asc" : undefined) : key === "name" ? "asc" : undefined });
  const salons = sortedSalons(report.salons, sort, params.dir, params.q);
  const y = k.yesterday;
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><RefreshBar scope="rapports-activite" fetchedAt={res.fetchedAt} /></div>
      <KpiGrid>
        <KpiCard label="Salons hier" value={y ? formatCount(y.salons) : "—"} hint={y ? `${formatCount(y.bookings)} réservations · ${dayShort(y.day)}` : "Aucune donnée"} />
        <KpiCard label="Moyenne salons / jour (7 j)" value={decimal1(k.last7Avg)} delta={k.avgDelta === null ? null : signed(k.avgDelta, 1)}
          hint={k.prev7Avg === null ? "Nécessite 14 jours de données" : `7 jours précédents : ${decimal1(k.prev7Avg)}`} />
        <KpiCard label={k.thisMonth ? `Salons en ${monthLong(`${k.thisMonth.month}-01`)}` : "Salons ce mois-ci"} value={k.thisMonth ? formatCount(k.thisMonth.salons) : "—"}
          hint={k.prevMonth ? `Total ${monthShort(`${k.prevMonth.month}-01`)} : ${formatCount(k.prevMonth.salons)}` : "Salons distincts à ce jour"} />
        <KpiCard label={`Salons depuis le ${dayShort(report.range.from)}`} value={formatCount(report.totals.salons)} hint={`${formatCount(report.totals.bookings)} réservations`} />
      </KpiGrid>
      <div className="grid gap-6 xl:grid-cols-2">
        <SalonsChartCard report={report} metric="salons" gran={params.gran} hrefFor={(g) => reportHref({ ...keep, gran: g === "day" ? undefined : g })} />
        <SalonsChartCard report={report} metric="bookings" gran={params.gran} hrefFor={(g) => reportHref({ ...keep, gran: g === "day" ? undefined : g })} />
      </div>
      <Panel className="space-y-4">
        <form method="get" action="/admin/rapports" className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="tab" value="activite" />
          {keep.gran && <input type="hidden" name="gran" value={keep.gran} />}
          {sort !== "bookings" && <input type="hidden" name="tri" value={sort} />}
          {params.dir !== "desc" && <input type="hidden" name="dir" value={params.dir} />}
          <h3 className="font-semibold text-slate-950">Salons ({salons.length})</h3>
          <input type="search" name="q" defaultValue={params.q} placeholder="Rechercher par nom" maxLength={80} className={`${inputClass} w-64`} />
          <button type="submit" className={buttonClass}>Rechercher</button>
        </form>
        {salons.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Aucun salon ne correspond à votre recherche.</p> : (
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white"><tr>{COLUMNS.map(([key, text, numeric]) => <Th key={key} numeric={numeric} href={sortHref(key)} active={sort === key} dir={params.dir}>{text}</Th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {salons.map((s) => (
                  <tr key={s.id || s.name}>
                    <td className="px-3 py-2 font-medium text-slate-950">{s.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCount(s.bookings)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCount(s.activeDays)}</td>
                    <td className="px-3 py-2">{dayFr(s.firstDay)}</td><td className="px-3 py-2">{dayFr(s.lastDay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
