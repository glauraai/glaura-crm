import Link from "next/link";
import { LeadProvenance } from "@/components/LeadProvenance";
import { isAdmin, isManagerOrAdmin, requireMember } from "@/lib/access";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/labels";
import { frenchDate } from "@/lib/crm-format";
import { getRecentlyViewedSalons, getSalonCount, getSalonOwners, getSalons } from "@/lib/salons";
import { shouldShowRecentStrip } from "@/lib/recent-salons";
import { timeAgo } from "@/lib/utils";
import { gtmPriorityBadgeStyle } from "@/lib/gtm/scoring";
import { formatRevenueEur } from "@/lib/prospection/ai-score";
import { SalonCard } from "@/components/SalonCard";
import { ClickableSalonRow } from "@/components/ClickableSalonRow";
import { DeleteLeadButton } from "@/components/DeleteLeadButton";
import { PipelineFilters } from "@/components/PipelineFilters";
import { RepProspectBoard } from "@/components/RepProspectBoard";
import { TourSelectionBar } from "@/components/tournees/TourSelectionBar";
import { getOpenTours } from "@/lib/tournees/queries";

export default async function SalonsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const viewer = await requireMember();
  const canManage = isManagerOrAdmin(viewer);
  if (!canManage && sp.scope !== "all") return <RepProspectBoard viewer={viewer} sp={sp} />;
  const canDelete = isAdmin(viewer);
  const isReadOnlyBrowse = !canManage && sp.scope === "all";
  const filterParams = canManage ? sp : { ...sp, owner: isReadOnlyBrowse ? sp.owner : undefined };
  const [salons, owners, total, recent] = await Promise.all([getSalons(filterParams, viewer), canManage || isReadOnlyBrowse ? getSalonOwners() : Promise.resolve([]), getSalonCount(filterParams, viewer), sp.q?.trim() ? Promise.resolve([]) : getRecentlyViewedSalons(viewer, { scope: sp.scope })]);
  const openTours = sp.view !== "cards" && salons.length ? await getOpenTours(viewer.id) : [];
  const page = Math.max(1, Math.min(100000, Number.parseInt(sp.page ?? "", 10) || 1));
  const href = (updates: Record<string, string>) => { const qs = new URLSearchParams(); for (const [key, value] of Object.entries(sp)) if (value) qs.set(key, value); for (const [key, value] of Object.entries(updates)) qs.set(key, value); return `/salons?${qs}`; };
  const currentListQs = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) if (value) currentListQs.set(key, value);
  const currentListHref = currentListQs.toString() ? `/salons?${currentListQs}` : "/salons";
  const detailHref = (salonId: string) =>
    currentListHref === "/salons" ? `/salons/${salonId}` : `/salons/${salonId}?back=${encodeURIComponent(currentListHref)}`;

  return (
    <div className="mx-auto max-w-7xl p-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Salons</h1>
          <p className="text-sm text-slate-500">{total.toLocaleString("fr-FR")} salons · historique conservé</p>
        </div>
        <Link href="/salons/new" className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600">
          + Ajouter un salon
        </Link>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <PipelineFilters params={filterParams} owners={owners} />
        <form className="flex" action="/salons">
          {/* preserve active filters on search */}
          {Object.entries(filterParams).filter(([k]) => k !== "q" && k !== "page").map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
          <input
            name="q"
            defaultValue={filterParams.q ?? ""}
            placeholder="Nom, téléphone, code postal (75006), arrondissement (6e), Insta…"
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
          />
        </form>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        {!canManage && (
          <div className="flex gap-1.5 rounded-lg bg-slate-100 p-1">
            <Link href={href({ scope: "", page: "1" })} className={`rounded-md px-3 py-1 font-medium ${!isReadOnlyBrowse ? "bg-white text-slate-950 shadow-xs" : "text-slate-600"}`}>
              Mon portefeuille
            </Link>
            <Link href={href({ scope: "all", page: "1" })} className={`rounded-md px-3 py-1 font-medium ${isReadOnlyBrowse ? "bg-white text-slate-950 shadow-xs" : "text-slate-600"}`}>
              Équipe (lecture seule)
            </Link>
          </div>
        )}
        <Link href={href({ sort: "rank", page: "1" })} className={`rounded-lg border px-3 py-2 font-medium ${sp.sort !== "recent" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"}`}>Tri par score TAM</Link>
        <Link href={href({ sort: "recent", page: "1" })} className={`rounded-lg border px-3 py-2 font-medium ${sp.sort === "recent" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"}`}>Plus récents</Link>
      </div>
      {isReadOnlyBrowse && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          Mode lecture seule : vous pouvez consulter les fiches et transcriptions de vos collègues pour vous inspirer, sans modifier leurs comptes.
        </p>
      )}
      {shouldShowRecentStrip(recent.length, sp.q) && (
        <section className="mb-4" aria-label="Consultés récemment">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Consultés récemment</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {recent.map((r) => (
              <Link key={r.id} href={detailHref(r.id)} className="rounded-2xl border border-slate-200 bg-white p-3 hover:border-rose-300">
                <p className="truncate text-sm font-semibold text-slate-900">{r.name}</p>
                <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                <p className="mt-1.5 truncate text-xs text-slate-500">{r.ownerName}</p>
                <p className="text-[11px] text-slate-400">{timeAgo(r.viewedAt)}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
      {salons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <p className="text-sm font-medium text-slate-600">Aucun salon ne correspond à la combinaison de filtres active.</p>
          <p className="mt-1 text-xs text-slate-400">Chaque filtre sélectionné s’ajoute aux autres (ET). Retirez un filtre ci-dessus ou réinitialisez la vue.</p>
          <Link href={sp.scope === "all" ? "/salons?scope=all" : "/salons"} className="mt-4 inline-block rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700">
            Réinitialiser tous les filtres
          </Link>
        </div>
      ) : sp.view !== "cards" ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-4"><span className="sr-only">Sélection</span></th>{["Salon", "TAM v5 & CA", "Provenance", "Statut", "Responsable", "Contact", "Prochaine action", ""].map((title, i) => <th key={i} className="p-4 font-medium">{title}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{salons.map(s => {
          const isPeerReadOnly = !canManage && s.assignedToId !== viewer.id;
          const bd = (s.gtmScoreBreakdown ?? {}) as { revenueEur?: number | null; revenueYear?: number | null; igFollowers?: number | null };
          const revLabel = formatRevenueEur(s.prospect?.revenueEur ?? bd.revenueEur, s.prospect?.revenueYear ?? bd.revenueYear);
          const igFoll = s.prospect?.instagramFollowers ?? bd.igFollowers ?? null;
          return <ClickableSalonRow key={s.id} href={detailHref(s.id)}><td className="p-4">{!isPeerReadOnly && <label className="flex h-9 w-9 items-center justify-center"><input type="checkbox" form="salon-selection" name="stop" value={`salon:${s.id}`} aria-label={`Sélectionner ${s.name}`} className="h-4 w-4" /></label>}</td><td className="p-4"><Link href={detailHref(s.id)} className="font-semibold text-slate-900 hover:text-rose-700">{s.name}</Link>{isPeerReadOnly && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Lecture seule</span>}<p className="mt-1 text-xs text-slate-500">{s.address ?? s.arrondissement}</p></td><td className="p-4"><div className="space-y-1">{s.gtmPriority ? <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${gtmPriorityBadgeStyle(s.gtmPriority)}`}>{s.gtmPriority === "S_A_SOURCER" ? "S à sourcer" : s.gtmPriority}{s.gtmScore != null ? ` · ${s.gtmScore}/100` : ""}</span> : <span className="text-xs text-slate-400">—</span>}{revLabel && <p className="text-xs font-semibold text-emerald-700">CA {revLabel}</p>}{igFoll != null && <p className="text-[11px] text-slate-500">{igFoll.toLocaleString("fr-FR")} ab. IG</p>}</div></td><td className="p-4"><LeadProvenance lead={s} /></td><td className="p-4">{STATUS_LABEL[s.status]}</td><td className="p-4">{s.assignedTo?.name ?? s.assignedTo?.email ?? "Non attribué"}</td><td className="p-4"><p>{s.phone ?? s.contactEmail ?? "À compléter"}</p>{s.instagram && <a href={`https://www.instagram.com/${s.instagram}`} target="_blank" rel="noreferrer" className="text-xs text-violet-700">@{s.instagram}</a>}</td><td className="p-4">{s.tasks[0] ? <><p>{s.tasks[0].title}</p><p className="mt-1 text-xs text-slate-500">{frenchDate(s.tasks[0].dueAt)}</p></> : s.nextActionAt ? frenchDate(s.nextActionAt) : "À planifier"}</td><td className="p-4"><div className="flex items-center gap-2">{!isPeerReadOnly ? <Link href={`/taches?salon=${s.id}`} className="whitespace-nowrap text-rose-700">Créer une tâche →</Link> : <Link href={detailHref(s.id)} className="whitespace-nowrap text-slate-600 hover:text-slate-900">Consulter →</Link>}{canDelete && <DeleteLeadButton salonId={s.id} salonName={s.name} />}</div></td></ClickableSalonRow>;
        })}</tbody></table></div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {salons.map((s) => (
            <SalonCard key={s.id} salon={s} canDelete={canDelete} detailHref={detailHref(s.id)} />
          ))}
        </div>
      )}
      {sp.view !== "cards" && salons.length > 0 && <div className="mt-4"><TourSelectionBar formId="salon-selection" openTours={openTours.map(t => ({ id: t.id, label: `${t.name ?? "Tournée"} · ${frenchDate(t.date)}` }))} /></div>}
      <div className="mt-5 flex items-center justify-between text-sm text-slate-600"><span>Page {page} sur {Math.max(1, Math.ceil(total / 50))}</span><div className="flex gap-4">{page > 1 && <Link href={href({ page: String(page - 1) })}>Précédent</Link>}{page * 50 < total && <Link href={href({ page: String(page + 1) })}>Suivant</Link>}</div></div>
    </div>
  );
}
