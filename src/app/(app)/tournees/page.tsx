import Link from "next/link";
import { isManagerOrAdmin, requireMember } from "@/lib/access";
import { frenchDate } from "@/lib/crm-format";
import { getAssignableUsers } from "@/lib/salons";
import { listTours } from "@/lib/tournees/queries";
import { tourProgress } from "@/lib/tournees/outcomes";

const input = "min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900";

export default async function ToursPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireMember();
  const manager = isManagerOrAdmin(user);
  const sp = await searchParams;
  const [tours, reps] = await Promise.all([listTours(user, manager ? sp.rep : undefined), manager ? getAssignableUsers() : Promise.resolve([])]);
  return <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight text-slate-950">Tournées</h1><p className="mt-1 text-sm text-slate-500">Sélectionnez des salons dans <Link href="/prospection" className="underline">Prospection</Link> ou <Link href="/salons" className="underline">Salons</Link>, puis « Créer une tournée ».</p></div>
      {manager && <form className="flex gap-2" action="/tournees"><select name="rep" aria-label="Commercial" defaultValue={sp.rep ?? ""} className={input}><option value="">Toute l’équipe</option>{reps.map(u => <option key={u.id} value={u.id}>{u.name ?? u.email}</option>)}</select><button className="min-h-10 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white">Filtrer</button></form>}
    </header>
    {sp.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{sp.error}</p>}
    <ul className="space-y-3">{tours.map(t => {
      const p = tourProgress(t.stops);
      const pct = p.total ? Math.round(((p.done + p.skipped) / p.total) * 100) : 0;
      return <li key={t.id}><Link href={`/tournees/${t.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-rose-300">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{t.name ?? `Tournée du ${frenchDate(t.date)}`}</p><p className="mt-0.5 text-sm text-slate-500">{frenchDate(t.date)}{manager && t.assignedTo ? ` · ${t.assignedTo.name ?? t.assignedTo.email}` : ""}</p></div><span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-sm font-semibold text-slate-700">{p.done + p.skipped}/{p.total}</span></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
      </Link></li>;
    })}</ul>
    {!tours.length && <p className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">Aucune tournée pour le moment. Les tournées automatiques par zone restent dans Prospection.</p>}
  </div>;
}
