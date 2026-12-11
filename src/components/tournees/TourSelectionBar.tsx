"use client";

import { useEffect, useState } from "react";
import { createTourFromSelection } from "@/lib/tournees/actions";
import { MAX_TOUR_STOPS } from "@/lib/tournees/refs";

export type OpenTour = { id: string; label: string };

const field = "min-h-11 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900";

// Sticky bar posting the `stop` checkboxes that carry form={formId} (anywhere on
// the page) to createTourFromSelection.
export function TourSelectionBar({ formId, openTours }: { formId: string; openTours: OpenTour[] }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const update = () => setCount(document.querySelectorAll(`input[name="stop"][form="${formId}"]:checked`).length);
    update();
    document.addEventListener("change", update);
    return () => document.removeEventListener("change", update);
  }, [formId]);
  const [target, setTarget] = useState("");
  return <form id={formId} action={createTourFromSelection} className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-300 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
    {!target && <input name="name" aria-label="Nom de la tournée" maxLength={120} placeholder="Nom de la tournée (facultatif)" className={`${field} min-w-48 flex-1`} />}
    {openTours.length > 0 && <label className="flex items-center gap-2 text-sm text-slate-600">ou ajouter à :
      <select name="tourneeId" value={target} onChange={(e) => setTarget(e.target.value)} className={field}><option value="">Nouvelle tournée</option>{openTours.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
    </label>}
    <button type="submit" disabled={count === 0 || count > MAX_TOUR_STOPS} className="min-h-11 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">{target ? "Ajouter à la tournée" : "Créer une tournée"} ({count})</button>
    {count > MAX_TOUR_STOPS && <span className="text-xs text-rose-700">{MAX_TOUR_STOPS} étapes maximum.</span>}
  </form>;
}
