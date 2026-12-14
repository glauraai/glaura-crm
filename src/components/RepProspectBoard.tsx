import Link from "next/link";
import { prisma } from "@/lib/db";
import { getRecentlyViewedSalons, getSalons, type ViewerScope } from "@/lib/salons";
import { shouldShowRecentStrip } from "@/lib/recent-salons";
import { moveOpportunityStage, moveSalonStage } from "@/lib/pipeline/actions";
import { OPPORTUNITY_STAGES, STAGE_META_MAP, mapSalonStatusToStage } from "@/lib/pipeline/stages";
import { REP_BOARD_COLUMNS, repBoardColumn, salonTier, sortByTier } from "@/lib/pipeline/rep-board";
import { gtmPriorityBadgeStyle } from "@/lib/gtm/scoring";
import { computeDealAgeDays } from "@/lib/pilotage/metrics";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/labels";
import { SubmitButton } from "@/components/SubmitButton";
import { cn, timeAgo } from "@/lib/utils";
import { areaLabel } from "@/lib/area-label";
import { TourSelectionBar } from "@/components/tournees/TourSelectionBar";
import { getOpenTours } from "@/lib/tournees/queries";
import { frenchDate } from "@/lib/crm-format";

const SELECTION_FORM = "salon-board-selection";

const BOARD_LIMIT = 300;

export async function RepProspectBoard({ viewer, sp }: { viewer: ViewerScope; sp: Record<string, string | undefined> }) {
  const q = sp.q?.trim();
  const sort = sp.sort === "recent" ? "recent" : "rank";
  const [fetched, recent, openTours] = await Promise.all([
    getSalons({ q, sort }, viewer, BOARD_LIMIT),
    q ? Promise.resolve([]) : getRecentlyViewedSalons(viewer),
    getOpenTours(viewer.id),
  ]);
  const salons = sort === "rank" ? sortByTier(fetched) : fetched;
  const opps = await prisma.opportunity.findMany({
    where: { salonId: { in: salons.map((s) => s.id) } },
    orderBy: { createdAt: "desc" },
    select: { id: true, salonId: true, stage: true, title: true, monthlyAmountEur: true, createdAt: true, lossReason: true },
  });
  const oppBySalon = new Map<string, (typeof opps)[number]>();
  for (const o of opps) if (!oppBySalon.has(o.salonId)) oppBySalon.set(o.salonId, o);

  const now = new Date();
  const cards = salons.map((salon) => {
    const opp = oppBySalon.get(salon.id) ?? null;
    return { salon, opp, stage: opp?.stage ?? mapSalonStatusToStage(salon.status) };
  });
  const byColumn = new Map(REP_BOARD_COLUMNS.map((c) => [c.key, [] as typeof cards]));
  for (const c of cards) byColumn.get(repBoardColumn(c.stage))?.push(c);

  const href = (updates: Record<string, string>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...updates })) if (v) qs.set(k, v);
    return `/salons?${qs}`;
  };
  const returnTo = href({});

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Salons et suivi</h1>
          <p className="text-sm text-slate-500">{salons.length} salon(s) dans votre portefeuille</p>
        </div>
        <Link href="/salons/new" className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600">
          + Ajouter un salon
        </Link>
      </div>

      {sp.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{sp.error}</p>}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <form className="flex" action="/salons">
          {sort === "recent" && <input type="hidden" name="sort" value="recent" />}
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder="Nom, téléphone, email, adresse, compte Insta…"
            className="w-72 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
          />
        </form>
        <Link href={href({ sort: "rank" })} className={`rounded-lg border px-3 py-2 font-medium ${sort !== "recent" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"}`}>Tri par grade (S → D)</Link>
        <Link href={href({ sort: "recent" })} className={`rounded-lg border px-3 py-2 font-medium ${sort === "recent" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"}`}>Plus récents</Link>
      </div>

      {shouldShowRecentStrip(recent.length, q) && (
        <section aria-label="Consultés récemment">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Consultés récemment</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {recent.map((r) => (
              <Link key={r.id} href={`/salons/${r.id}`} className="rounded-2xl border border-slate-200 bg-white p-3 hover:border-rose-300">
                <p className="truncate text-sm font-semibold text-slate-900">{r.name}</p>
                <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                <p className="text-[11px] text-slate-400">{timeAgo(r.viewedAt)}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {REP_BOARD_COLUMNS.map((col) => {
          const items = byColumn.get(col.key) ?? [];
          return (
            <section key={col.key} className="flex flex-col rounded-xl border border-slate-200 bg-slate-100/70 p-3">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">{col.label}</h2>
                <span className="text-sm font-bold text-slate-900">{items.length}</span>
              </div>
              <div className="space-y-2.5">
                {items.map(({ salon, opp, stage }) => {
                  const meta = STAGE_META_MAP[stage];
                  const area = areaLabel(salon.arrondissement, salon.address);
                  const tier = salonTier(salon);
                  return (
                    <article key={salon.id} className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/salons/${salon.id}`} className="text-sm font-semibold text-slate-900 hover:text-rose-600">
                          {salon.name}
                        </Link>
                        <label className="-m-2 flex h-9 w-9 shrink-0 items-center justify-center">
                          <input type="checkbox" form={SELECTION_FORM} name="stop" value={`salon:${salon.id}`} aria-label={`Ajouter ${salon.name} à une tournée`} className="h-4 w-4" />
                        </label>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", meta.badgeClass)}>{meta.label}</span>
                        {tier && (
                          <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-semibold", gtmPriorityBadgeStyle(tier))} title="Grade TAM">
                            {tier === "S_A_SOURCER" ? "S à sourcer" : tier === "A_SOURCER" ? "A à sourcer" : tier}{salon.gtmScore != null ? ` · ${salon.gtmScore}/100` : ""}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{opp?.title ?? "Abonnement Glaura"}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
                        <span className="font-medium text-emerald-700">
                          {opp?.monthlyAmountEur ? `${opp.monthlyAmountEur} € HT/m` : "MRR à préciser"}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          J+{computeDealAgeDays(opp?.createdAt ?? salon.createdAt, now)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{salon.assignedTo?.name ?? salon.assignedTo?.email ?? "Non attribué"}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-700">
                        {area && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700" title={salon.address ?? salon.arrondissement ?? undefined}>
                            {area}
                          </span>
                        )}
                        <span>{salon.phone ?? "Téléphone à compléter"}</span>
                      </p>
                      {salon.instagram && (
                        <a href={`https://www.instagram.com/${salon.instagram}`} target="_blank" rel="noreferrer" className="text-xs text-violet-700">@{salon.instagram}</a>
                      )}
                      {opp?.lossReason && stage === "PERDU" && <p className="mt-1 text-xs text-rose-600">Motif : {opp.lossReason}</p>}

                      <form action={opp ? moveOpportunityStage : moveSalonStage} className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2">
                        {opp ? <input type="hidden" name="opportunityId" value={opp.id} /> : <input type="hidden" name="salonId" value={salon.id} />}
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <div className="flex gap-1.5">
                          <select name="stage" defaultValue={stage} className="h-8 flex-1 rounded border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800">
                            {OPPORTUNITY_STAGES.map((s) => (
                              <option key={s.stage} value={s.stage}>{s.label}</option>
                            ))}
                          </select>
                          <SubmitButton className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700">OK</SubmitButton>
                        </div>
                        <input name="lossReason" placeholder="Motif si Perdu…" className="h-7 w-full rounded border border-slate-200 px-2 text-[11px] text-slate-700" />
                      </form>
                    </article>
                  );
                })}
                {items.length === 0 && <p className="py-4 text-center text-xs text-slate-400">Aucun prospect</p>}
              </div>
            </section>
          );
        })}
      </div>

      {salons.length > 0 && (
        <TourSelectionBar
          formId={SELECTION_FORM}
          openTours={openTours.map((t) => ({ id: t.id, label: `${t.name ?? "Tournée"} · ${frenchDate(t.date)}` }))}
        />
      )}
    </div>
  );
}
