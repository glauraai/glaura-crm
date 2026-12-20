import Link from "next/link";
import { loadBookingsReport } from "@/lib/admin/reports/loaders";
import { loadSalonsPerDay } from "@/lib/admin/reports/loaders";
import { resolveBookingRange, MAX_BOOKING_RANGE_DAYS, parisDay } from "@/lib/admin/reports/dates";
import { SOURCE_INFO, sourceFullLabel, statusLabel, type BookingSource } from "@/lib/admin/reports/booking-rules";
import type { BookingsReport, BookingRow } from "@/lib/admin/reports/bookings-aggregate";
import { dayFr, decimal1, eur2, timeFr } from "@/lib/admin/reports/format";
import { reportHref } from "@/lib/admin/reports/href";
import type { ReportParams } from "@/lib/admin/reports/search-params";
import { formatCount } from "@/lib/admin/dashboard-format";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { RangeForm } from "./RangeForm";
import { SalonsChartCard } from "./SalonsChart";
import { BarList, Chip, ErrorNote, InfoNote, KpiCard, KpiGrid, Panel, Section } from "./ui";

const PERIODS = [["today", "Aujourd’hui"], ["yesterday", "Hier"], ["week", "Semaine (7 jours)"], ["range", "Plage"]] as const;

function Summary({ r }: { r: BookingsReport }) {
  const { laura } = r;
  return (
    <div className="space-y-3">
      <KpiGrid cols={5}>
        <KpiCard icon="🧾" iconBg="bg-sky-50" label="Réservations" value={formatCount(r.totalBookings)} />
        <KpiCard icon="💶" iconBg="bg-emerald-50" label="Revenu généré" value={eur2(r.revenue)} hint="Réservations validées uniquement" />
        <KpiCard icon="👛" iconBg="bg-orange-50" label="Encaissé par Glaura" value={eur2(r.platformCollected)} hint="Paiements Stripe confirmés" />
        <KpiCard icon="🏪" iconBg="bg-purple-50" label="Prestataires" value={formatCount(r.providerCount)} />
        <KpiCard icon="📊" iconBg="bg-teal-50" label="Moyenne / prestataire" value={r.providerCount ? decimal1(r.avgPerProvider) : "0"} />
      </KpiGrid>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-pink-100 bg-white px-4 py-3"
        title="Les relances d’un même créneau (lien de paiement expiré) comptent une seule fois ; un créneau abandonné puis réservé plus tard dans la conversation n’est pas compté.">
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 via-pink-500 to-purple-600 text-lg">💬</span>
        <span className="text-sm font-medium text-slate-500">Laura · Instagram DM</span>
        <span className="text-xl font-semibold tabular-nums text-slate-950">{formatCount(laura.total)}</span>
        <span className="flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">⏳ {laura.pending} en attente</span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">✅ {laura.validated} {laura.validated > 1 ? "validées" : "validée"}</span>
          <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">❌ {laura.cancelled} {laura.cancelled > 1 ? "annulées" : "annulée"}</span>
        </span>
      </div>
      <KpiGrid cols={3}>
        <KpiCard icon="✅" iconBg="bg-emerald-50" label="Validées" value={formatCount(r.categories.validated)} tone="good" />
        <KpiCard icon="⏳" iconBg="bg-amber-50" label="En attente" value={formatCount(r.categories.pending)} />
        <KpiCard icon="❌" iconBg="bg-rose-50" label="Annulées" value={formatCount(r.categories.cancelled)} tone="bad" />
      </KpiGrid>
      <KpiGrid cols={5}>
        <KpiCard icon="📱" iconBg="bg-violet-50" label="App" value={formatCount(r.origins.app)} />
        <KpiCard icon="✍️" iconBg="bg-pink-50" label="App SP" value={formatCount(r.origins.appManual)} />
        <KpiCard icon="🌐" iconBg="bg-indigo-50" label="Web" value={formatCount(r.origins.website)} />
        <KpiCard icon="🖥️" iconBg="bg-teal-50" label="Web SP" value={formatCount(r.origins.panelManual)} />
        <KpiCard icon="💭" iconBg="bg-slate-100" label="Autre" value={formatCount(r.origins.other)} hint="DM Laura, concierge, origine inconnue" />
      </KpiGrid>
      <Panel>
        <h3 className="mb-3 font-semibold text-slate-950">Sources détaillées</h3>
        <BarList rows={(Object.entries(r.sources) as [BookingSource, number][]).sort((a, b) => b[1] - a[1]).map(([s, n]) => ({ label: sourceFullLabel(s), value: n }))} />
      </Panel>
    </div>
  );
}

function ValidatedTable({ rows }: { rows: BookingRow[] }) {
  if (rows.length === 0) return <p className="px-4 py-3 text-sm text-slate-500">Aucune réservation validée pour ce prestataire.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500">{["Service", "Source", "Client", "Email", "Téléphone", "Montant", "Statut", "Heure"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((b) => (
            <tr key={b.id}>
              <td className="px-3 py-2">{b.service}</td>
              <td className="px-3 py-2"><span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700" title={SOURCE_INFO[b.source].label}>{sourceFullLabel(b.source)}</span></td>
              <td className="px-3 py-2">{b.customer}</td><td className="px-3 py-2 text-slate-500">{b.email}</td><td className="px-3 py-2 text-slate-500">{b.phone}</td>
              <td className="px-3 py-2 tabular-nums">{eur2(b.amount)}</td><td className="px-3 py-2">{statusLabel(b.status)}</td><td className="px-3 py-2 tabular-nums">{timeFr(b.createdAtMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Providers({ r }: { r: BookingsReport }) {
  if (r.providers.length === 0) return <InfoNote>Aucune réservation pour cette sélection.</InfoNote>;
  return (
    <ul className="space-y-2">
      {r.providers.map((p, i) => (
        <li key={p.id}>
          <details className="rounded-xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <span className="w-6 text-sm text-slate-400">{i + 1}</span>
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-950">{p.name}</span><span className="block truncate text-xs text-slate-500">{p.email || "—"}</span></span>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{p.counts.validated} validées</span>
            </summary>
            <div className="space-y-3 border-t border-slate-100 p-4">
              <p className="flex flex-wrap gap-4 text-sm text-slate-600">
                <span>Total <b>{p.counts.total}</b></span><span>En attente <b className="text-amber-700">{p.counts.pending}</b></span>
                <span>Annulées <b className="text-rose-700">{p.counts.cancelled}</b></span><span>Validées <b className="text-emerald-700">{p.counts.validated}</b></span>
                <span>Revenu <b>{eur2(p.revenue)}</b></span>
                <Link href={`/admin/prestataires/${encodeURIComponent(p.id)}`} className="text-rose-700 hover:underline">Fiche prestataire →</Link>
              </p>
              <ValidatedTable rows={p.validated} />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export async function BookingsView({ params }: { params: ReportParams }) {
  const resolved = resolveBookingRange(params.periode, params.du, params.au);
  const keep = (extra: Record<string, string | undefined> = {}) =>
    reportHref({ periode: params.periode === "yesterday" ? undefined : params.periode, du: params.periode === "range" ? params.du : undefined, au: params.periode === "range" ? params.au : undefined, ...extra });
  const [bookings, chart] = await Promise.all([resolved.ok ? loadBookingsReport(resolved.range) : null, loadSalonsPerDay()]);
  const subtitle = resolved.ok ? (resolved.range.from === resolved.range.to ? dayFr(resolved.range.from) : `${dayFr(resolved.range.from)} → ${dayFr(resolved.range.to)}`) : null;
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><RefreshBar scope="rapports-reservations" fetchedAt={bookings?.ok ? bookings.fetchedAt : null} /></div>
      <Panel className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {PERIODS.map(([id, label]) => <Chip key={id} href={reportHref({ periode: id === "yesterday" ? undefined : id, ...(id === "range" ? { du: params.du, au: params.au } : {}) })} active={params.periode === id}>{label}</Chip>)}
        </div>
        {params.periode === "range" && <RangeForm hidden={{ periode: "range" }} from={params.du} to={params.au} max={parisDay()} />}
        <p className="text-xs text-slate-500">
          Réservations groupées par date de création (Europe/Paris){subtitle ? ` · ${subtitle}` : ""}. Plage de {MAX_BOOKING_RANGE_DAYS} jours maximum. Comptes de test, blocs d’agenda et paiements abandonnés exclus.
        </p>
      </Panel>
      {!resolved.ok && params.periode === "range" && (params.du || params.au) && <ErrorNote message={resolved.error} />}
      {!resolved.ok && !(params.du || params.au) && <InfoNote>Choisissez une plage de dates.</InfoNote>}
      {bookings && !bookings.ok && <ErrorNote message={bookings.error} />}
      {bookings?.ok && (
        <>
          {bookings.data.truncated && <ErrorNote message="Trop de réservations sur cette période : les résultats sont partiels. Choisissez une plage plus courte." />}
          <Summary r={bookings.data.report} />
        </>
      )}
      <Section title="Réservations créées par jour" hint="Rapport d’activité des salons, jours complets uniquement (hier au plus tard).">
        {chart.ok ? <SalonsChartCard report={chart.data} metric="bookings" gran={params.gran} hrefFor={(g) => keep({ gran: g === "day" ? undefined : g })} /> : <ErrorNote message={chart.error} />}
      </Section>
      {bookings?.ok && <Section title="Prestataires" hint="Classés par réservations validées. Le détail liste les réservations validées."><Providers r={bookings.data.report} /></Section>}
    </div>
  );
}
