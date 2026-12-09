"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { FrenchDatePicker } from "@/components/FrenchDatePicker";

const DURATIONS = [15, 30, 45, 60, 90, 120] as const;
const field = "h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

/**
 * Inline editor for a planned activity. Saving also updates the linked
 * Google Calendar event (or creates one when `canCreateEvent`).
 */
export function ActivityEditForm({
  action,
  today,
  initial,
  linkedToCalendar,
  canCreateEvent,
  offerMeet,
  defaultOpen,
  anchorId,
}: {
  action: (fd: FormData) => Promise<void>;
  today: string;
  initial: { date: string; time: string; durationMin: number; notes: string };
  linkedToCalendar: boolean;
  canCreateEvent: boolean;
  offerMeet: boolean;
  defaultOpen: boolean;
  anchorId: string;
}) {
  const [date, setDate] = useState(initial.date);
  const [syncCalendar, setSyncCalendar] = useState(true);
  const durations: number[] = DURATIONS.includes(initial.durationMin as (typeof DURATIONS)[number])
    ? [...DURATIONS]
    : [...DURATIONS, initial.durationMin].sort((a, b) => a - b);

  return (
    <details id={anchorId} open={defaultOpen} className="mt-1 scroll-mt-4 text-xs">
      <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-rose-700">Modifier</summary>
      <form action={action} className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2 text-[11px] font-medium text-slate-500">
            <span className="block">Date</span>
            <FrenchDatePicker name="scheduledDate" value={date} today={today} onChange={setDate} className={`${field} mt-0.5`} />
          </div>
          <label className="text-[11px] font-medium text-slate-500">
            Heure
            <input type="time" name="scheduledTime" defaultValue={initial.time} required className={`${field} mt-0.5`} />
          </label>
          <label className="text-[11px] font-medium text-slate-500">
            Durée
            <select name="durationMin" defaultValue={initial.durationMin} className={`${field} mt-0.5`}>
              {durations.map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </label>
        </div>
        <textarea name="notes" rows={2} defaultValue={initial.notes} placeholder="Notes…" className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100" />

        {linkedToCalendar && (
          <p className="text-[11px] text-indigo-800">L’événement Google Agenda sera mis à jour (les invités sont prévenus).</p>
        )}
        {!linkedToCalendar && canCreateEvent && (
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-[11px] text-slate-700">
              <input type="checkbox" name="syncCalendar" checked={syncCalendar} onChange={(e) => setSyncCalendar(e.target.checked)} />
              Ajouter à Google Agenda
            </label>
            {syncCalendar && offerMeet && (
              <label className="flex items-center gap-2 text-[11px] text-slate-700">
                <input type="checkbox" name="withMeet" defaultChecked />
                Démo en visio (lien Google Meet)
              </label>
            )}
          </div>
        )}

        <SubmitButton className="w-full rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
          {linkedToCalendar ? "Enregistrer & mettre à jour l’agenda" : "Enregistrer"}
        </SubmitButton>
      </form>
    </details>
  );
}
