import Link from "next/link";
import { ProviderCard } from "@/components/admin/providers/ProviderCard";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { requireAdmin } from "@/lib/access";
import { loadProviderList } from "@/lib/admin/providers/list";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const FILTERS = [["all", "Tous"], ["active", "Actifs"], ["inactive", "Inactifs"]] as const;
const input = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";

function href(params: { statut: string; q: string; page?: number }) {
  const qs = new URLSearchParams();
  if (params.statut !== "all") qs.set("statut", params.statut);
  if (params.q) qs.set("q", params.q);
  if (params.page && params.page > 1) qs.set("page", String(params.page));
  const s = qs.toString();
  return `/admin/prestataires${s ? `?${s}` : ""}`;
}

export default async function ProvidersPage({ searchParams }: { searchParams: Promise<{ statut?: string; q?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  let list: Awaited<ReturnType<typeof loadProviderList>> | null = null;
  let error: string | null = null;
  try {
    list = await loadProviderList(sp);
  } catch (err) {
    console.error("[admin-prestataires] chargement impossible", err);
    error = "Impossible de charger les prestataires (Firestore indisponible).";
  }
  const status = list?.params.status ?? "all";
  const q = list?.params.q ?? "";
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Prestataires</h1></div>
        <div className="flex items-center gap-3"><RefreshBar scope="prestataires" fetchedAt={list?.fetchedAt} /><Link href="/onboarding" className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-medium text-white">Créer un compte salon</Link></div>
      </header>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p>}
      {list && (
        <>
          <section aria-label="Indicateurs" className="grid gap-4 sm:grid-cols-3">
            {([["Total", list.kpis.total], ["Actifs", list.kpis.active], ["Inactifs", list.kpis.inactive]] as const).map(([label, n]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold text-slate-950">{n.toLocaleString("fr-FR")}</p></div>
            ))}
          </section>
          <div className="flex flex-wrap items-center gap-3">
            <nav aria-label="Filtre" className="flex gap-4 text-sm">
              {FILTERS.map(([value, label]) => (
                <Link key={value} href={href({ statut: value, q })} aria-current={status === value ? "page" : undefined} className={status === value ? "font-semibold text-rose-700" : "text-slate-500"}>{label}</Link>
              ))}
            </nav>
            <form action="/admin/prestataires" className="ml-auto flex gap-2">
              {status !== "all" && <input type="hidden" name="statut" value={status} />}
              <input name="q" defaultValue={q} aria-label="Rechercher un prestataire" placeholder="Nom, email, téléphone…" maxLength={100} className={cn(input, "w-64")} />
              <button className={input}>Rechercher</button>
            </form>
          </div>
          <ul className="space-y-3">
            {list.page.items.map((r) => <li key={r.uid}><ProviderCard row={r} crmSalonId={list.salonByProvider.get(r.uid)} /></li>)}
            {list.page.items.length === 0 && <li className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Aucun prestataire.</li>}
          </ul>
          <nav aria-label="Pagination" className="flex items-center justify-between text-sm text-slate-500">
            <span>{list.page.total.toLocaleString("fr-FR")} résultat(s) · page {list.page.page} / {list.page.pageCount}</span>
            <span className="flex gap-4">
              {list.page.page > 1 && <Link href={href({ statut: status, q, page: list.page.page - 1 })} className="text-rose-700">← Précédent</Link>}
              {list.page.page < list.page.pageCount && <Link href={href({ statut: status, q, page: list.page.page + 1 })} className="text-rose-700">Suivant →</Link>}
            </span>
          </nav>
        </>
      )}
    </div>
  );
}
