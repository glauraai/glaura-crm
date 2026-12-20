import { requireAdmin } from "@/lib/access";
import { loadProviderKpis, loadUserCounts, METRICS_WINDOW_DAYS, type Loaded } from "@/lib/admin/dashboard";
import Link from "next/link";
import { loadSubscriptionsOverview } from "@/lib/admin/billing/data";
import type { CachedLoaded } from "@/lib/admin/cache";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { formatCount, formatDelta, formatEur } from "@/lib/admin/dashboard-format";

export const dynamic = "force-dynamic";

function Card({ label, value, hint, error }: { label: string; value: string; hint?: string | null; error?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-950">{value}</p>
      {error ? <p role="alert" className="mt-1 text-xs text-rose-700">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}

/** Same isolation as the dashboard loaders: a failing subscriptions read must not break the page. */
async function loadSubs(): Promise<CachedLoaded<Awaited<ReturnType<typeof loadSubscriptionsOverview>>>> {
  try {
    const data = await loadSubscriptionsOverview();
    return { ok: true, data, fetchedAt: data.fetchedAt };
  } catch (err) {
    console.error("[admin-dashboard] subscriptions", err);
    return { ok: false, error: "Impossible de charger les abonnements." };
  }
}

const oldest = (...rs: Loaded<unknown>[]) => { const t = rs.flatMap((r) => (r.ok && "fetchedAt" in r && typeof r.fetchedAt === "number" ? [r.fetchedAt] : [])); return t.length ? Math.min(...t) : null; };
const errorOf = <T,>(r: Loaded<T>) => (r.ok ? undefined : r.error);

export default async function AdminDashboardPage() {
  await requireAdmin();
  const [counts, kpis, subs] = await Promise.all([loadUserCounts(), loadProviderKpis(), loadSubs()]);
  const c = counts.ok ? counts.data : null;
  const k = kpis.ok ? kpis.data : null;
  const b = subs.ok ? subs.data.summary.buckets : null;
  const subCard = (label: string, n: number | undefined) => (
    <Link href="/admin/facturation" className="block"><Card label={label} value={formatCount(n)} error={errorOf(subs)} /></Link>
  );
  const period = `${METRICS_WINDOW_DAYS} derniers jours`;
  const vs = (cur?: number, prev?: number | null) => { const d = formatDelta(cur, prev); return d ? `${d} vs période précédente` : period; };
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Tableau de bord</h1></div><RefreshBar scope="dashboard" fetchedAt={oldest(counts, kpis, subs)} /></header>
      <section aria-label="Comptes" className="grid gap-4 sm:grid-cols-3">
        <Card label="Clients" value={formatCount(c?.customers)} error={errorOf(counts)} />
        <Card label="Prestataires" value={formatCount(c?.providers)} error={errorOf(counts)} />
        <Card label="Prestataires actifs" value={formatCount(c?.activeProviders)} error={errorOf(counts)} />
      </section>
      <section aria-label="Abonnements" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {subCard("Payants", b?.paying)}
        {subCard("En échec", b?.failing)}
        {subCard("Gratuits", b?.free)}
        {subCard("En essai", b?.trialing)}
      </section>
      <section aria-label="Indicateurs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card label="Volume d’affaires (GMV)" value={formatEur(k?.gmvEur)} hint={vs(k?.gmvEur, k?.gmvPrevEur)} error={errorOf(kpis)} />
        <Card label="Commission" value={formatEur(k?.commissionEur)} hint={vs(k?.commissionEur, k?.commissionPrevEur)} error={errorOf(kpis)} />
        <Card label="Réservations validées" value={formatCount(k?.bookingsValidated)} hint={vs(k?.bookingsValidated, k?.bookingsValidatedPrev)} error={errorOf(kpis)} />
        <Card label="Salons actifs (avec réservation)" value={formatCount(k?.activeProviders)} hint={vs(k?.activeProviders, k?.activeProvidersPrev)} error={errorOf(kpis)} />
        <Card label="MRR abonnements" value={formatEur(k?.subscriptionMrrEur)} hint={k ? `${formatCount(k.payingSubscribers)} abonnés payants` : undefined} error={errorOf(kpis)} />
      </section>
    </div>
  );
}
