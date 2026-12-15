import Link from "next/link";
import { loadProviderMetrics } from "@/lib/admin/reports/loaders";
import {
  absoluteChange, avgBasket, cancelRate, conversion, percentChange, PROVIDER_PERIOD_LABELS, repeatRate, resolveProviderQuery, visibleProviders,
  isProviderSortKey, MAX_PROVIDER_RANGE_DAYS, MIN_VIEWS_FOR_CONVERSION, MIN_PROVIDER_DAY, type ProviderPeriod,
} from "@/lib/admin/reports/provider-metrics-logic";
import { dayFr, eur2, instantFr, percent, dateTimeFr } from "@/lib/admin/reports/format";
import { reportHref } from "@/lib/admin/reports/href";
import { yesterday } from "@/lib/admin/reports/dates";
import type { ProviderMetricsReport } from "@/lib/admin/reports/remote-schemas";
import type { ReportParams } from "@/lib/admin/reports/search-params";
import { formatCount, formatEur } from "@/lib/admin/dashboard-format";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { RangeForm } from "./RangeForm";
import { buttonClass, Chip, ErrorNote, InfoNote, inputClass, KpiCard, KpiGrid, Panel, Th } from "./ui";

const PERIODS = Object.keys(PROVIDER_PERIOD_LABELS) as ProviderPeriod[];
const COLUMNS: [string, string, boolean][] = [
  ["name", "Salon", false], ["signup", "Inscription", false], ["bookings", "Réservations", true], ["gmv", "GMV", true], ["basket", "Panier moyen", true],
  ["deposits", "Acomptes", true], ["services", "Services", true], ["views", "Vues", true], ["conversion", "Vue → résa", true], ["customers", "Clients", true], ["last", "Dernière résa", false],
];

function Kpis({ r }: { r: ProviderMetricsReport }) {
  const k = r.kpis;
  const viewsHint = r.views.status === "ready" ? "Vues des pages salon sur la période" : r.views.status === "not_configured" ? "Vues non configurées" : "Vues indisponibles";
  return (
    <KpiGrid>
      <KpiCard label="GMV" value={formatEur(k.gmvEur)} hint="Valeur des réservations validées" delta={percentChange(k.gmvEur, k.gmvPrevEur)} />
      <KpiCard label="Commission Glaura" value={formatEur(k.commissionEur)} hint="Commission perçue sur les réservations" delta={percentChange(k.commissionEur, k.commissionPrevEur)} />
      <KpiCard label="Réservations validées" value={formatCount(k.bookingsValidated)} hint={`${formatCount(k.bookingsCreated)} créées · ${formatCount(k.bookingsCancelled)} annulées`} delta={percentChange(k.bookingsValidated, k.bookingsValidatedPrev)} />
      <KpiCard label="Salons actifs" value={`${k.activeProviders} / ${k.totalProviders}`} hint="Salons avec au moins une réservation" delta={absoluteChange(k.activeProviders, k.activeProvidersPrev)} />
      <KpiCard label="Part marketplace" value={percent(k.marketplaceShare)} hint="Réservations apportées par Glaura vs réservations manuelles des salons" />
      <KpiCard label="Nouveaux salons" value={formatCount(k.newProviders)} hint={`${formatCount(k.newProvidersWithBooking)} avec une réservation`} />
      <KpiCard label="Salons perdus" value={k.churnedProviders === null ? "—" : formatCount(k.churnedProviders)} hint={k.churnedProviders === null ? "Nécessite une période précédente" : "Actifs la période précédente, sans réservation sur celle-ci"} />
      <KpiCard label="Taux de clients récurrents" value={percent(k.repeatCustomerRate)} hint={`Sur ${formatCount(k.uniqueCustomers)} clients distincts`} />
      <KpiCard label="Concentration top 10" value={percent(k.top10GmvShare)} hint="Part du GMV des 10 plus gros salons" />
      <KpiCard label="MRR abonnements" value={formatEur(k.subscriptionMrrEur)} hint={`${formatCount(k.payingSubscribers)} salons payants`} />
      <KpiCard label="Acomptes" value={formatCount(k.depositsCount)} hint={`${formatEur(k.depositsEur)} encaissés`} />
      <KpiCard label="Vues des pages" value={r.views.status === "ready" ? formatCount(r.views.total) : "—"} hint={viewsHint} />
    </KpiGrid>
  );
}

export async function ProvidersView({ params }: { params: ReportParams }) {
  const resolved = resolveProviderQuery(params.pp, params.du, params.au);
  const report = resolved.ok ? await loadProviderMetrics(resolved.query) : null;
  const sort = isProviderSortKey(params.tri) ? params.tri : "gmv";
  const base = { tab: "prestataires", pp: params.pp === "last30" ? undefined : params.pp, du: params.pp === "custom" ? params.du : undefined, au: params.pp === "custom" ? params.au : undefined };
  const tableHref = (over: Record<string, string | undefined | false>) =>
    reportHref({ ...base, tri: sort === "gmv" ? undefined : sort, dir: params.dir === "desc" ? undefined : params.dir, masquer: params.masquer && "1", q: params.q, ...over });
  const sortHref = (key: string) => tableHref({ tri: key === "gmv" && params.dir === "desc" && sort !== "gmv" ? undefined : key, dir: key === sort ? (params.dir === "desc" ? "asc" : undefined) : key === "name" ? "asc" : undefined });
  const rows = report?.ok ? visibleProviders(report.data.providers, { sort, dir: params.dir, hideZero: params.masquer, q: params.q }) : [];
  const total = report?.ok ? report.data.providers.length : 0;
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><RefreshBar scope="rapports-prestataires" fetchedAt={report?.ok ? report.fetchedAt : null} /></div>
      <Panel className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((p) => <Chip key={p} href={reportHref({ tab: "prestataires", pp: p === "last30" ? undefined : p, ...(p === "custom" ? { du: params.du, au: params.au } : {}) })} active={params.pp === p}>{PROVIDER_PERIOD_LABELS[p]}</Chip>)}
        </div>
        {params.pp === "custom" && <RangeForm hidden={{ tab: "prestataires", pp: "custom" }} from={params.du} to={params.au} min={MIN_PROVIDER_DAY} max={yesterday()} />}
        <p className="text-xs text-slate-500">Jours complets uniquement, jusqu’à hier (Europe/Paris) ; {MAX_PROVIDER_RANGE_DAYS} jours maximum en plage personnalisée. Les variations comparent à la période précédente de même durée.</p>
      </Panel>
      {!resolved.ok && (params.du || params.au) && <ErrorNote message={resolved.error} />}
      {!resolved.ok && !(params.du || params.au) && <InfoNote>Choisissez une plage de dates.</InfoNote>}
      {report && !report.ok && <ErrorNote message={report.error} />}
      {report?.ok && (
        <>
          <p className="text-xs text-slate-500">Données au {dateTimeFr(report.data.cachedAt ?? report.data.generatedAt)}</p>
          <Kpis r={report.data} />
          <Panel className="space-y-4">
            <form method="get" action="/admin/rapports" className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="tab" value="prestataires" />
              {base.pp && <input type="hidden" name="pp" value={base.pp} />}
              {base.du && <input type="hidden" name="du" value={base.du} />}
              {base.au && <input type="hidden" name="au" value={base.au} />}
              {sort !== "gmv" && <input type="hidden" name="tri" value={sort} />}
              {params.dir !== "desc" && <input type="hidden" name="dir" value={params.dir} />}
              <input type="search" name="q" defaultValue={params.q} placeholder="Nom ou email du salon" maxLength={80} className={`${inputClass} w-64`} />
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="masquer" value="1" defaultChecked={params.masquer} />Masquer les salons à 0 réservation</label>
              <button type="submit" className={buttonClass}>Filtrer</button>
              <span className="text-xs text-slate-500">{rows.length} salon{rows.length > 1 ? "s" : ""} sur {total}</span>
            </form>
            {rows.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Aucun salon ne correspond à ces filtres.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr>{COLUMNS.map(([key, text, numeric]) => <Th key={key} numeric={numeric} href={sortHref(key)} active={sort === key} dir={params.dir}>{text}</Th>)}<Th>Canaux</Th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((p) => (
                      <tr key={p.id}>
                        <td className="max-w-60 px-3 py-2"><Link href={`/admin/prestataires/${encodeURIComponent(p.id)}`} className="block truncate font-medium text-slate-950 hover:text-rose-700">{p.name}</Link><span className="block truncate text-xs text-slate-500">{p.email || "—"}</span></td>
                        <td className="whitespace-nowrap px-3 py-2">{instantFr(p.signupDate)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{p.created} / {p.validated} / {p.cancelled}<span className="block text-xs text-slate-400">annul. {percent(cancelRate(p))}</span></td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatEur(p.gmvEur)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{avgBasket(p) === null ? "—" : eur2(avgBasket(p))}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCount(p.depositsCount)}<span className="block text-xs text-slate-400">{formatEur(p.depositsEur)}</span></td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCount(p.servicesBooked)}<span className="block text-xs text-slate-400">{p.activeServices === null ? "—" : `${p.activeServices} actifs`}</span></td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCount(p.views)}</td>
                        <td className="px-3 py-2 text-right tabular-nums" title={`App + web ÷ vues, affiché dès ${MIN_VIEWS_FOR_CONVERSION} vues`}>{percent(conversion(p), 1)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCount(p.uniqueCustomers)}<span className="block text-xs text-slate-400">{percent(repeatRate(p))} récurrents</span></td>
                        <td className="whitespace-nowrap px-3 py-2">{instantFr(p.lastBookingAt)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">App {p.origins.app} · Web {p.origins.website}<span className="block text-slate-400">Laura {p.origins.laura} · Manuel {p.origins.manual}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <p className="text-xs text-slate-500">{report.data.range.allTime ? `Depuis toujours (${report.data.range.timeZone})` : `${dayFr(report.data.range.from)} → ${dayFr(report.data.range.to)} (${report.data.range.timeZone})`}</p>
          {report.data.notes.map((n) => <p key={n} className="text-xs text-slate-500">{n}</p>)}
        </>
      )}
    </div>
  );
}
