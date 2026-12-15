import Link from "next/link";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { requireAdmin } from "@/lib/access";
import { VideoActions } from "@/components/admin/content/VideoActions";
import { loadQueries, loadVideoPage, loadVideoStats } from "@/lib/admin/content/videos";
import { parsePage } from "@/lib/admin/content/queries-logic";
import { parseVideoParams, videoHref, VIDEO_STATUSES } from "@/lib/admin/content/videos-logic";
import { frenchDate } from "@/lib/crm-format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const input = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const STATUS_LABEL: Record<string, string> = { approved: "Active", pending: "En attente", rejected: "Refusée", suspended: "Suspendue", deleted: "Supprimée" };
const STATUS_COLOR: Record<string, string> = { approved: "text-emerald-700", suspended: "text-amber-700", deleted: "text-rose-700", rejected: "text-rose-700" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ContentPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const view = first(sp.vue) === "demandes" ? "demandes" : "videos";
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Contenu</h1></header>
      <nav aria-label="Vue" className="flex gap-4 text-sm">
        {([["videos", "Vidéos"], ["demandes", "Demandes salons"]] as const).map(([v, label]) => (
          <Link key={v} href={v === "videos" ? "/admin/contenu" : "/admin/contenu?vue=demandes"} aria-current={view === v ? "page" : undefined} className={view === v ? "font-semibold text-rose-700" : "text-slate-500"}>{label}</Link>
        ))}
      </nav>
      {view === "videos" ? <Videos sp={sp} /> : <Queries page={parsePage(sp.page)} />}
    </div>
  );
}

async function Videos({ sp }: { sp: SP }) {
  const params = parseVideoParams(sp);
  const [stats, list] = await Promise.all([
    loadVideoStats().catch((err) => { console.error("[admin-contenu] stats", err); return null; }),
    loadVideoPage(params).catch((err) => { console.error("[admin-contenu] liste", err); return null; }),
  ]);
  if (!list) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">Impossible de charger les vidéos (Firestore indisponible).</p>;
  const kpis = stats ? ([["Total", stats.total], ["Actives", stats.active], ["Suspendues", stats.suspended], ["Supprimées", stats.deleted], ["Glowee", stats.glowee], ["Glower", stats.glower]] as const) : [];
  return (
    <>
      <div className="flex justify-end"><RefreshBar scope="contenu" fetchedAt={list.fetchedAt} /></div>
      {stats ? (
        <section aria-label="Indicateurs" className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {kpis.map(([label, n]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold text-slate-950">{n.toLocaleString("fr-FR")}</p></div>)}
        </section>
      ) : <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Indicateurs indisponibles.</p>}
      <form action="/admin/contenu" className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-500">Statut<select name="statut" defaultValue={params.statut} className={cn(input, "mt-1 block")}><option value="all">Tous</option>{VIDEO_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
        <label className="text-xs text-slate-500">Type<select name="type" defaultValue={params.type} className={cn(input, "mt-1 block")}><option value="all">Tous</option><option value="glowee">Glowee (salon)</option><option value="glower">Glower (cliente)</option></select></label>
        <label className="text-xs text-slate-500">Priorité<select name="priorite" defaultValue={params.priorite} className={cn(input, "mt-1 block")}><option value="all">Toutes</option><option value="boost">Boostées</option><option value="normal">Non boostées</option></select></label>
        <label className="text-xs text-slate-500">Du<input type="date" name="du" defaultValue={params.du ?? ""} className={cn(input, "mt-1 block")} /></label>
        <label className="text-xs text-slate-500">Au<input type="date" name="au" defaultValue={params.au ?? ""} className={cn(input, "mt-1 block")} /></label>
        <label className="text-xs text-slate-500">Recherche<input name="q" defaultValue={params.q} maxLength={100} placeholder="Légende, utilisateur…" className={cn(input, "mt-1 block w-52")} /></label>
        <button className={input}>Filtrer</button>
      </form>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr>{["Vidéo", "Type", "Statut", "Prestataire", "Créée le", "Actions"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.items.map((v) => (
              <tr key={`${v.collection}/${v.id}`} className="align-top">
                <td className="p-4">
                  <div className="flex gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote CDN thumbnails, not worth next/image config */}
                    {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" className="h-16 w-12 rounded object-cover" /> : <div className="h-16 w-12 rounded bg-slate-100" />}
                    <div className="max-w-60"><p className="line-clamp-2 font-medium text-slate-950">{v.caption || "Sans légende"}</p><p className="text-xs text-slate-500">{v.username}</p>{v.videoUrl && <a href={v.videoUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-rose-700">Voir la vidéo</a>}</div>
                  </div>
                </td>
                <td className="p-4">{v.collection === "videos" ? "Glowee" : "Glower"}{v.isBoosted && <p className="text-xs font-medium text-rose-700">Boostée</p>}</td>
                <td className={cn("p-4", STATUS_COLOR[v.status])}>{STATUS_LABEL[v.status] ?? v.status}</td>
                <td className="p-4">{v.providerId ? <Link href={`/admin/prestataires/${v.providerId}`} className="text-rose-700">Fiche prestataire</Link> : <span className="text-slate-400">—</span>}</td>
                <td className="p-4 text-slate-500">{v.createdAtMs ? frenchDate(new Date(v.createdAtMs)) : "—"}</td>
                <td className="p-4"><VideoActions video={v} /></td>
              </tr>
            ))}
            {list.items.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-500">Aucune vidéo.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager total={list.total} page={list.page} pageCount={list.pageCount} href={(page) => videoHref({ ...params, page })} />
    </>
  );
}

async function Queries({ page }: { page: number }) {
  const list = await loadQueries(page).catch((err) => { console.error("[admin-contenu] demandes", err); return null; });
  if (!list) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">Impossible de charger les demandes.</p>;
  return (
    <>
      <div className="flex justify-end"><RefreshBar scope="contenu" fetchedAt={list.fetchedAt} /></div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr>{["Nom", "Email", "WhatsApp", "Plateforme", "Type", "Date"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.items.map((q) => (
              <tr key={q.id}><td className="p-4 font-medium text-slate-950">{q.name || "—"}</td><td className="p-4">{q.email || "—"}</td><td className="p-4">{q.whatsapp || "—"}</td><td className="p-4">{q.platform || "—"}</td><td className="p-4">{q.type || "—"}</td><td className="p-4 text-slate-500">{q.timestampMs ? frenchDate(new Date(q.timestampMs), true) : "—"}</td></tr>
            ))}
            {list.items.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-500">Aucune demande.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager total={list.total} page={list.page} pageCount={list.pageCount} href={(p) => `/admin/contenu?vue=demandes${p > 1 ? `&page=${p}` : ""}`} />
    </>
  );
}

function Pager({ total, page, pageCount, href }: { total: number; page: number; pageCount: number; href: (page: number) => string }) {
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between text-sm text-slate-500">
      <span>{total.toLocaleString("fr-FR")} résultat(s) · page {page} / {pageCount}</span>
      <span className="flex gap-4">
        {page > 1 && <Link href={href(page - 1)} className="text-rose-700">← Précédent</Link>}
        {page < pageCount && <Link href={href(page + 1)} className="text-rose-700">Suivant →</Link>}
      </span>
    </nav>
  );
}
