import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/SubmitButton";
import { StopCard } from "@/components/tournees/StopCard";
import { requireMember } from "@/lib/access";
import { frenchDate } from "@/lib/crm-format";
import { deleteTour } from "@/lib/tournees/actions";
import { itineraryLegs } from "@/lib/tournees/itinerary";
import { TOUR_OUTCOMES, tourProgress } from "@/lib/tournees/outcomes";
import { getTour } from "@/lib/tournees/queries";

export default async function TourPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tour = await getTour(user, id);
  if (!tour) notFound();
  const progress = tourProgress(tour.stops);
  const pct = progress.total ? Math.round(((progress.done + progress.skipped) / progress.total) * 100) : 0;
  const legs = itineraryLegs(tour.stops);
  return <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
    <Link href="/tournees" className="text-sm text-slate-500 hover:text-slate-900">← Toutes les tournées</Link>
    <header className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div><h1 className="text-xl font-semibold text-slate-950">{tour.name ?? `Tournée du ${frenchDate(tour.date)}`}</h1><p className="mt-0.5 text-sm text-slate-500">{frenchDate(tour.date)} · {tour.assignedTo?.name ?? tour.assignedTo?.email ?? "Non attribuée"}</p></div>
      <div><div className="flex justify-between text-sm font-medium text-slate-700"><span>{progress.done + progress.skipped}/{progress.total} étapes</span><span>{progress.done} faites · {progress.skipped} passées · {progress.remaining} à faire</span></div><div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div></div>
      {Object.keys(progress.byOutcome).length > 0 && <div className="flex flex-wrap gap-1.5">{Object.entries(progress.byOutcome).map(([key, n]) => <span key={key} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{TOUR_OUTCOMES[key as keyof typeof TOUR_OUTCOMES] ?? key} : {n}</span>)}</div>}
      {legs.length > 0 && <div className="flex flex-wrap gap-2">{legs.map(leg => <a key={leg.url} href={leg.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700">Ouvrir l’itinéraire à pied · Étapes {leg.startIndex + 1}–{leg.endIndex + 1}</a>)}</div>}
    </header>
    {sp.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{sp.error}</p>}
    <ol className="space-y-3">{tour.stops.map((stop, i) => <StopCard key={stop.id} stop={stop} tourneeId={tour.id} index={i} isFirst={i === 0} isLast={i === tour.stops.length - 1} />)}</ol>
    {!tour.stops.length && <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Cette tournée n’a plus d’étape.</p>}
    <form action={deleteTour} className="pt-2 text-center"><input type="hidden" name="tourneeId" value={tour.id} /><SubmitButton pendingLabel="Suppression…" className="min-h-11 rounded-lg px-4 text-sm text-slate-500 hover:text-rose-700">Supprimer la tournée</SubmitButton></form>
  </div>;
}
