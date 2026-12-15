import Link from "next/link";
import { PERIODS } from "@/lib/analytics/aggregate";
import type { AnalyticsView as View } from "@/lib/analytics/view";
import { LineChart } from "./LineChart";

export type AnalyticsState =
  | { kind: "unavailable"; reason: string }
  | { kind: "empty" }
  | { kind: "ok"; view: View };

const CHANNEL_LABELS: Record<string, string> = {
  ai: "Assistants IA", paid: "Payant", email: "Email", sms: "SMS", social: "Réseaux sociaux", search: "Recherche", internal: "Interne", direct: "Direct",
};
const SOURCE_LABELS: Record<string, string> = { chatgpt: "ChatGPT", perplexity: "Perplexity", claude: "Claude", gemini: "Gemini", copilot: "Copilot" };
const sourceLabel = (s: string) => SOURCE_LABELS[s.toLowerCase()] ?? s;
const nf = new Intl.NumberFormat("fr-FR");
const fmt = (n: number) => nf.format(Math.round(n));
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1).replace(".", ",")} %`);

function Delta({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-slate-400">vs période préc. : —</span>;
  const up = value >= 0;
  return <span className={`text-xs ${up ? "text-emerald-600" : "text-rose-600"}`}>{up ? "▲" : "▼"} {Math.abs(value).toFixed(0)} % vs période préc.</span>;
}

const card = "rounded-xl border border-slate-200 bg-white p-4";

function Funnel({ title, steps }: { title: string; steps: View["funnel"]["web"] }) {
  const top = Math.max(1, steps[0]?.value ?? 0);
  return (
    <div className={card}>
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      <ol className="space-y-2">
        {steps.map((s) => (
          <li key={s.key}>
            <div className="flex justify-between text-sm"><span>{s.label}</span><span><strong>{fmt(s.value)}</strong> <span className="text-slate-400">{s.conversion === null ? "" : `· ${pct(s.conversion)}`}</span></span></div>
            <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-rose-500" style={{ width: `${Math.min(100, (s.value / top) * 100)}%` }} /></div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; visitors: number; bookings: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex justify-between text-sm"><span>{r.label}</span><span><strong>{fmt(r.visitors)}</strong> visiteurs · {fmt(r.bookings)} résa</span></div>
          <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-slate-700" style={{ width: `${(r.visitors / top) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsPage({ state, period }: { state: AnalyticsState; period: number }) {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-950">Analytics</h1>
        <nav aria-label="Période" className="flex gap-1">
          {PERIODS.map((p) => (
            <Link key={p} href={`/analytics?period=${p}`} aria-current={p === period ? "true" : undefined} className={`rounded-lg px-3 py-1.5 text-sm ${p === period ? "bg-rose-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{p} jours</Link>
          ))}
        </nav>
      </header>
      {state.kind === "unavailable" && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          Le service d’analytics est injoignable pour le moment ({state.reason === "not_configured" ? "configuration manquante" : state.reason}). Réessaie dans quelques minutes.
        </div>
      )}
      {state.kind === "empty" && (
        <div role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Pas encore de données sur cette période. Glaura Track n’a rien collecté pour les {period} derniers jours.
        </div>
      )}
      {state.kind === "ok" && <Sections view={state.view} />}
    </div>
  );
}

function Sections({ view }: { view: View }) {
  const days = view.funnel.trend.map((d) => d.day);
  return (
    <>
      <p className="text-xs text-slate-400">Du {view.current.from} au {view.current.to} · comparé à {view.previous.from} → {view.previous.to} · mis à jour {view.generatedAt}</p>
      <section aria-labelledby="funnel" className="space-y-3">
        <h2 id="funnel" className="text-lg font-semibold">Entonnoir de réservation</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={card}><p className="text-sm text-slate-500">Réservations (total)</p><p className="text-3xl font-semibold">{fmt(view.funnel.bookings)}</p><Delta value={view.funnel.bookingsDelta} /></div>
          <div className={card}><p className="text-sm text-slate-500">Visiteurs (web + app)</p><p className="text-3xl font-semibold">{fmt(view.funnel.visitors)}</p><Delta value={view.funnel.visitorsDelta} /></div>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Funnel title="Web (marketplace, sites salons, embed)" steps={view.funnel.web} />
          <Funnel title="App mobile" steps={view.funnel.app} />
        </div>
        <p className="text-xs text-slate-400">Les réservations sont comptées côté serveur : elles ne sont pas réparties entre web et app.</p>
        <div className={card}><LineChart title="Visiteurs et réservations par jour" days={days} series={[
          { label: "Visiteurs", color: "#e11d48", values: view.funnel.trend.map((d) => d.visitors) },
          { label: "Réservations", color: "#0f172a", values: view.funnel.trend.map((d) => d.bookings) },
        ]} /></div>
      </section>
      <section aria-labelledby="sources" className="space-y-3">
        <h2 id="sources" className="text-lg font-semibold">Sources de trafic</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className={card}>
            <Bars rows={view.sources.channels.map((c) => ({ label: CHANNEL_LABELS[c.channel] ?? c.channel, visitors: c.visitors, bookings: c.bookings }))} />
          </div>
          <div className={`${card} border-rose-200 bg-rose-50/40`}>
            <h3 className="mb-3 text-sm font-semibold">Assistants IA</h3>
            {view.sources.ai.length === 0 ? <p className="text-sm text-slate-500">Aucun visiteur venu d’un assistant IA sur cette période.</p>
              : <Bars rows={view.sources.ai.map((s) => ({ label: sourceLabel(s.source), visitors: s.visitors, bookings: s.bookings }))} />}
          </div>
        </div>
        <div className={card}><LineChart title="Visiteurs par jour, tous canaux et assistants IA" days={days} series={[
          { label: "Tous canaux", color: "#0f172a", values: view.sources.trend.map((d) => d.visitors) },
          { label: "Assistants IA", color: "#e11d48", values: view.sources.aiTrend.map((d) => d.visitors) },
        ]} /></div>
      </section>
      <section aria-labelledby="app" className="space-y-3">
        <h2 id="app" className="text-lg font-semibold">App mobile</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <div className={card}><p className="text-sm text-slate-500">Installs iOS</p><p className="text-2xl font-semibold">{fmt(view.app.totals.installs.ios)}</p></div>
          <div className={card}><p className="text-sm text-slate-500">Installs Android</p><p className="text-2xl font-semibold">{fmt(view.app.totals.installs.android)}</p></div>
          <div className={card}><p className="text-sm text-slate-500">Actifs / jour iOS</p><p className="text-2xl font-semibold">{fmt(view.app.totals.activeUsers.ios / days.length)}</p></div>
          <div className={card}><p className="text-sm text-slate-500">Actifs / jour Android</p><p className="text-2xl font-semibold">{fmt(view.app.totals.activeUsers.android / days.length)}</p><Delta value={view.app.installsDelta} /></div>
        </div>
        <div className={card}><LineChart title="Installs et utilisateurs actifs par jour" days={days} series={[
          { label: "Installs", color: "#e11d48", values: view.app.daily.map((d) => d.installs) },
          { label: "Actifs iOS", color: "#0f172a", values: view.app.daily.map((d) => d.ios) },
          { label: "Actifs Android", color: "#16a34a", values: view.app.daily.map((d) => d.android) },
        ]} /></div>
      </section>
    </>
  );
}
