import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { frenchDate } from "@/lib/crm-format";
import { moveStop, recordStopResult, removeStop, reopenStop } from "@/lib/tournees/actions";
import { stopMapsUrl } from "@/lib/tournees/itinerary";
import { TOUR_OUTCOMES } from "@/lib/tournees/outcomes";
import type { TourStopView } from "@/lib/tournees/queries";

const tap = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold";
const STATUS_BADGE = {
  A_FAIRE: ["À faire", "bg-slate-100 text-slate-700"],
  FAIT: ["Fait", "bg-emerald-100 text-emerald-800"],
  PASSE: ["Passé", "bg-amber-100 text-amber-800"],
} as const;

function Hidden({ stopId, tourneeId }: { stopId: string; tourneeId: string }) {
  return <><input type="hidden" name="stopId" value={stopId} /><input type="hidden" name="tourneeId" value={tourneeId} /></>;
}

function ResultForm({ stop, tourneeId }: { stop: TourStopView; tourneeId: string }) {
  return <form action={recordStopResult} className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3">
    <Hidden stopId={stop.id} tourneeId={tourneeId} />
    <fieldset className="flex gap-2"><legend className="sr-only">Canal</legend>
      {[["VISITE", "Visite"], ["APPEL", "Appel"]].map(([value, label]) => <label key={value} className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-sm font-medium has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50"><input type="radio" name="channel" value={value} defaultChecked={value === "VISITE"} />{label}</label>)}
    </fieldset>
    <select name="outcome" aria-label="Résultat" defaultValue="" className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Résultat…</option>{Object.entries(TOUR_OUTCOMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    <textarea name="note" aria-label="Note" maxLength={2000} rows={2} placeholder="Note (facultatif)" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
    <div className="grid grid-cols-2 gap-2"><SubmitButton name="status" value="FAIT" className={`${tap} bg-emerald-600 text-white hover:bg-emerald-700`}>Fait</SubmitButton><SubmitButton name="status" value="PASSE" className={`${tap} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>Passer</SubmitButton></div>
  </form>;
}

function ResultSummary({ stop, tourneeId }: { stop: TourStopView; tourneeId: string }) {
  const outcome = stop.outcome && stop.outcome in TOUR_OUTCOMES ? TOUR_OUTCOMES[stop.outcome as keyof typeof TOUR_OUTCOMES] : null;
  return <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
    <p>{stop.status === "FAIT" ? [stop.channel === "APPEL" ? "Appel" : "Visite", outcome].filter(Boolean).join(" · ") : "Étape passée"}{stop.doneAt ? ` · ${frenchDate(stop.doneAt, true)}` : ""}</p>
    {stop.note && <p className="mt-1 whitespace-pre-wrap text-slate-600">{stop.note}</p>}
    <form action={reopenStop} className="mt-2"><Hidden stopId={stop.id} tourneeId={tourneeId} /><SubmitButton className={`${tap} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>Rouvrir</SubmitButton></form>
  </div>;
}

export function StopCard({ stop, tourneeId, index, isFirst, isLast }: { stop: TourStopView; tourneeId: string; index: number; isFirst: boolean; isLast: boolean }) {
  const [label, badge] = STATUS_BADGE[stop.status];
  const place = [stop.address, stop.postalCode && !stop.address?.includes(stop.postalCode) ? stop.postalCode : null].filter(Boolean).join(", ");
  const link = "inline-flex min-h-11 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium";
  return <li className={`rounded-2xl border bg-white p-4 shadow-xs ${stop.status === "A_FAIRE" ? "border-slate-200" : "border-slate-100 opacity-90"}`}>
    <div className="flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {stop.href ? stop.external ? <a href={stop.href} target="_blank" rel="noreferrer" className="font-semibold text-slate-900 hover:underline">{stop.name}</a> : <Link href={stop.href} className="font-semibold text-slate-900 hover:underline">{stop.name}</Link> : <span className="font-semibold text-slate-900">{stop.name}</span>}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${stop.kind === "salon" ? "bg-sky-100 text-sky-800" : "bg-violet-100 text-violet-800"}`}>{stop.kind === "salon" ? "Salon" : "Prospect"}</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge}`}>{label}</span>
        </div>
        {place && <p className="mt-1 text-sm text-slate-500">{place}</p>}
      </div>
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      {stop.phone && <a href={`tel:${stop.phone}`} className={`${link} text-emerald-700`}>Appeler</a>}
      {stop.instagram && <a href={`https://www.instagram.com/${stop.instagram.replace(/^@/, "")}`} target="_blank" rel="noreferrer" className={`${link} text-violet-700`}>Instagram</a>}
      <a href={stopMapsUrl(stop)} target="_blank" rel="noreferrer" className={`${link} text-sky-700`}>Maps</a>
    </div>
    {stop.status === "A_FAIRE" ? <ResultForm stop={stop} tourneeId={tourneeId} /> : <ResultSummary stop={stop} tourneeId={tourneeId} />}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <form action={moveStop} className="flex gap-2"><Hidden stopId={stop.id} tourneeId={tourneeId} />
        <button name="direction" value="up" disabled={isFirst} aria-label="Monter" className="min-h-11 min-w-11 rounded-lg border border-slate-200 bg-white text-lg disabled:opacity-30">↑</button>
        <button name="direction" value="down" disabled={isLast} aria-label="Descendre" className="min-h-11 min-w-11 rounded-lg border border-slate-200 bg-white text-lg disabled:opacity-30">↓</button>
      </form>
      <form action={removeStop} className="ml-auto"><Hidden stopId={stop.id} tourneeId={tourneeId} /><SubmitButton className="min-h-11 rounded-lg px-3 text-sm text-slate-500 hover:text-rose-700">Retirer</SubmitButton></form>
    </div>
  </li>;
}
