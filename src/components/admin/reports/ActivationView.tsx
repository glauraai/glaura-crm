import { loadActivation } from "@/lib/admin/reports/loaders";
import { parisDay, resolveActivationRange } from "@/lib/admin/reports/dates";
import { dateTimeFr, dayFr, dayShort } from "@/lib/admin/reports/format";
import { reportHref } from "@/lib/admin/reports/href";
import type { ActivationReport } from "@/lib/admin/reports/remote-schemas";
import type { ReportParams } from "@/lib/admin/reports/search-params";
import { formatCount } from "@/lib/admin/dashboard-format";
import { BarChart } from "./charts";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { RangeForm } from "./RangeForm";
import { BarList, buttonClass, Chip, ErrorNote, InfoNote, inputClass, KpiCard, KpiGrid, Panel, Section } from "./ui";

// Labels of backend entry points / analytics events (Flutter activationLabels, translated).
const LABELS: Record<string, string> = {
  activation_home: "Découverte (accueil)", map_search: "Recherche sur la carte", search: "Recherche", feed: "Fil vidéo", salon: "Page salon",
  reel: "Reel vidéo", booking_resume: "Réservation reprise", unknown: "Non attribué", mobile_app_bootstrap: "Lancements de l’app",
  service_viewed: "Service consulté", booking_slot_selected: "Créneau choisi", checkout_started: "Paiement démarré", booking_created: "Réservation client réussie",
};
const label = (k: string) => LABELS[k] ?? k;
const PRESETS = [["1", "Aujourd’hui"], ["7", "7 jours"], ["30", "30 jours"], ["custom", "Plage"]] as const;

function Funnel({ steps }: { steps: { event: string; users: number }[] }) {
  const initial = Math.max(1, steps[0]?.users ?? 1);
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].users : null;
        return (
          <li key={s.event} className="text-sm">
            <div className="flex justify-between"><span className="text-slate-700">{i + 1}. {label(s.event)}</span><span className="tabular-nums font-medium text-slate-950">{formatCount(s.users)}</span></div>
            <div className="mt-1 h-3 rounded-full bg-slate-100"><div className="h-3 rounded-full bg-rose-500" style={{ width: `${(s.users / initial) * 100}%` }} /></div>
            <p className="mt-0.5 text-xs text-slate-400">
              {Math.round((s.users / initial) * 100)} % du départ{prev !== null && (prev === 0 ? " · aucune personne à l’étape précédente" : ` · ${Math.round((s.users / prev) * 100)} % de l’étape précédente`)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function Results({ r }: { r: ActivationReport }) {
  const b = r.bookings;
  const a = r.analytics;
  const dayPoints = (rows: { date: string; value: number }[], what: string) => rows.map((d) => ({ label: dayShort(d.date), tooltip: `${dayFr(d.date)} · ${d.value} ${what}`, value: d.value }));
  return (
    <>
      <Section title="Résultats des réservations" hint="Réservations de l’app client · toutes versions et plateformes">
        <KpiGrid>
          <KpiCard label="Réservations app confirmées" value={formatCount(b.validated)} hint="Actuellement réservées ou terminées" tone="good" />
          <KpiCard label="Clients ayant réservé" value={formatCount(b.uniqueBookers)} hint="Clients identifiés distincts avec une réservation confirmée" />
          <KpiCard label="Premiers réservants app" value={b.firstAppBookers === null ? "Indisponible" : formatCount(b.firstAppBookers)}
            hint={b.firstAppBookers === null ? "L’historique complet n’a pas pu être établi." : "Première réservation app confirmée dans la période"} />
          <KpiCard label="Tentatives de réservation" value={formatCount(b.created)} hint={`${b.pending} en attente · ${b.cancelled} annulées`} />
        </KpiGrid>
        {b.created === 0 && <InfoNote>Aucune réservation client n’a été créée dans l’app sur cette période. Essayez une plage plus large.</InfoNote>}
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Réservations par jour" hint="Réservations confirmées de chaque jour de création">
          <Panel><BarChart title="Réservations confirmées par jour" points={dayPoints(b.daily.map((d) => ({ date: d.date, value: d.validated })), "confirmées")} /></Panel>
        </Section>
        <Section title="Point d’entrée des réservations" hint="Réservations app confirmées par point d’entrée">
          <Panel><BarList rows={b.entryPoints.map((e) => ({ label: label(e.key), value: e.count }))} empty="Aucune réservation confirmée." />
            <p className="mt-3 text-xs text-slate-400">« Non attribué » inclut les anciennes réservations sans suivi de source.</p></Panel>
        </Section>
      </div>
      <Section title="Activité de l’app" hint="Événements mobiles observés en production · personnes ayant accepté les statistiques">
        {a.status !== "ready" ? (
          <InfoNote>{a.status === "not_configured" ? "Connectez la source de données analytics pour voir l’activité de l’app ici. Les résultats de réservation restent disponibles ci-dessus." : "Le service analytics n’a pas renvoyé de rapport complet. Actualisez pour réessayer. Les résultats de réservation restent disponibles ci-dessus."}</InfoNote>
        ) : (
          <div className="space-y-6">
            {a.funnel && a.funnel.steps.length > 0 && (
              <Panel className="space-y-3">
                <h3 className="font-semibold text-slate-950">Parcours jusqu’au paiement</h3>
                <p className="text-sm text-slate-500">Personnes réalisant ces étapes dans l’ordre, sous {a.funnel.windowDays} jours.</p>
                <Funnel steps={a.funnel.steps} />
                <p className="text-xs text-slate-400">Chaque étape doit survenir dans la plage choisie ; les parcours récents peuvent encore aboutir. Le suivi des créneaux démarre avec la nouvelle version : les anciennes versions ne peuvent pas compléter ce tunnel mesuré.</p>
              </Panel>
            )}
            <div className="grid gap-6 lg:grid-cols-2">
              <Panel className="space-y-3"><h3 className="font-semibold text-slate-950">Portée du parcours</h3>
                <BarList rows={a.stages.map((s) => ({ label: label(s.event), value: s.users }))} empty="Aucune observation sur cette période." />
                <p className="text-xs text-slate-400">Comptes indépendants par étape, pas un tunnel ordonné. Les lancements sont des ouvertures observées, pas des téléchargements.</p></Panel>
              <Panel className="space-y-3"><h3 className="font-semibold text-slate-950">Versions de l’app</h3>
                <BarList rows={a.versions.map((v) => ({ label: v.version, value: v.users }))} empty="Aucune observation sur cette période." /></Panel>
            </div>
            <Panel className="space-y-3"><h3 className="font-semibold text-slate-950">Activité quotidienne</h3>
              <BarChart title="Personnes actives par jour" points={dayPoints(a.daily.map((d) => ({ date: d.date, value: d.activeUsers })), "personnes actives")} /></Panel>
          </div>
        )}
      </Section>
      <p className="text-xs text-slate-400">
        Instantané : {dateTimeFr(r.generatedAt)} · {dayFr(r.range.from)} → {dayFr(r.range.to)} ({r.range.timeZone}). Les comptes de test et les réservations créées manuellement par les salons sont exclus.
      </p>
    </>
  );
}

export async function ActivationView({ params }: { params: ReportParams }) {
  const resolved = resolveActivationRange(params.preset, params.du, params.au);
  const report = resolved.ok ? await loadActivation(resolved.range, params.plateforme, params.version) : null;
  const keep = { tab: "activation", plateforme: params.plateforme === "all" ? undefined : params.plateforme, version: params.version };
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><RefreshBar scope="rapports-activation" fetchedAt={report?.ok ? report.fetchedAt : null} /></div>
      <Panel className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map(([id, text]) => <Chip key={id} href={reportHref({ ...keep, preset: id === "7" ? undefined : id, ...(id === "custom" ? { du: params.du, au: params.au } : {}) })} active={params.preset === id}>{text}</Chip>)}
        </div>
        {params.preset === "custom" && <RangeForm hidden={{ tab: "activation", preset: "custom", ...(params.plateforme !== "all" ? { plateforme: params.plateforme } : {}), ...(params.version ? { version: params.version } : {}) }} from={params.du} to={params.au} max={parisDay()} />}
        <form method="get" action="/admin/rapports" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
          <input type="hidden" name="tab" value="activation" />
          {params.preset !== "7" && <input type="hidden" name="preset" value={params.preset} />}
          {params.preset === "custom" && params.du && <input type="hidden" name="du" value={params.du} />}
          {params.preset === "custom" && params.au && <input type="hidden" name="au" value={params.au} />}
          <label className="text-sm text-slate-600">Plateforme
            <select name="plateforme" defaultValue={params.plateforme} className={`${inputClass} ml-2`}><option value="all">iOS + Android</option><option value="ios">iOS</option><option value="android">Android</option></select></label>
          <label className="text-sm text-slate-600">Version exacte<input name="version" defaultValue={params.version} placeholder="Toutes les versions" maxLength={40} className={`${inputClass} ml-2 w-44`} /></label>
          <button type="submit" className={buttonClass}>Appliquer à l’activité</button>
        </form>
        <p className="text-xs text-slate-500">Dates en Europe/Paris, 31 jours maximum. La plateforme et la version ne filtrent que l’activité de l’app ; les résultats de réservation incluent toutes les versions.</p>
      </Panel>
      {!resolved.ok && (params.du || params.au) && <ErrorNote message={resolved.error} />}
      {!resolved.ok && !(params.du || params.au) && <InfoNote>Choisissez une plage de dates.</InfoNote>}
      {report && !report.ok && <ErrorNote message={report.error} />}
      {report?.ok && <Results r={report.data} />}
    </div>
  );
}
