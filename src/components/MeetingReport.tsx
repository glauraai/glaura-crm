"use client";

import { useState, useTransition } from "react";
import { analyzeMeetingReport, applyMeetingReport, ensureMeetingActivity, type CalendarMeetingRef, type ReportDraft } from "@/lib/meetings/report-actions";
import { OPPORTUNITY_STAGES } from "@/lib/pipeline/stages";

const field = "w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs";

type Props = {
  activityId: string | null;
  initialReport: string;
  /** Google event not yet linked to a CRM activity: it is created on first save. */
  calendarRef?: CalendarMeetingRef;
  salonId?: string | null;
  salonOptions?: Array<{ id: string; name: string }>;
  fieldId: string;
};

export function MeetingReport({ activityId: linkedId, initialReport, calendarRef, salonId, salonOptions = [], fieldId }: Props) {
  const [activityId, setActivityId] = useState(linkedId);
  const [chosenSalon, setChosenSalon] = useState(salonId ?? "");
  const [report, setReport] = useState(initialReport);
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [hasOpportunity, setHasOpportunity] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (task: () => Promise<void>) =>
    start(async () => {
      try {
        await task();
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Une erreur est survenue.");
      }
    });

  const analyze = () =>
    run(async () => {
      setMessage(null);
      let id = activityId;
      if (!id) {
        if (!calendarRef || !chosenSalon) throw new Error("Choisissez le salon de ce rendez-vous.");
        id = await ensureMeetingActivity(calendarRef, chosenSalon);
        setActivityId(id);
      }
      const res = await analyzeMeetingReport(id, report);
      setDraft(res.draft);
      setHasOpportunity(res.opportunityStage !== null);
      setMessage(res.notice ?? null);
    });

  const apply = () =>
    run(async () => {
      if (!draft || !activityId) return;
      setMessage(await applyMeetingReport(activityId, draft));
      setDraft(null);
    });

  const patch = (changes: Partial<ReportDraft>) => setDraft((d) => (d ? { ...d, ...changes } : d));

  return (
    <div className="space-y-2 border-t border-slate-200/70 pt-2.5 text-xs">
      <label className="block font-semibold text-slate-700" htmlFor={`report-${fieldId}`}>Compte rendu</label>
      <textarea
        id={`report-${fieldId}`}
        value={report}
        onChange={(e) => setReport(e.target.value)}
        rows={3}
        maxLength={8000}
        placeholder="Ce qui s'est dit, objections, prochaine étape…"
        className={field}
      />
      {!activityId && !salonId && (
        <select value={chosenSalon} onChange={(e) => setChosenSalon(e.target.value)} className={field} aria-label="Salon du rendez-vous">
          <option value="">Salon concerné…</option>
          {salonOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <button
        type="button"
        onClick={analyze}
        disabled={pending || !report.trim() || (!activityId && !chosenSalon)}
        className="rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
      >
        {pending && !draft ? "Analyse…" : "Analyser"}
      </button>

      {draft && (
        <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2.5">
          {draft.summary && <p className="text-slate-700">{draft.summary}</p>}
          {hasOpportunity ? (
            <select value={draft.stage} onChange={(e) => patch({ stage: e.target.value as ReportDraft["stage"] })} className={field}>
              <option value="">Ne pas changer l’étape</option>
              {OPPORTUNITY_STAGES.map((s) => <option key={s.stage} value={s.stage}>{s.label}</option>)}
            </select>
          ) : (
            <p className="text-slate-500">Ce salon n’a pas d’opportunité : l’étape ne sera pas modifiée.</p>
          )}
          {hasOpportunity && draft.stage === "PERDU" && (
            <input value={draft.lossReason} onChange={(e) => patch({ lossReason: e.target.value })} placeholder="Motif de perte" className={field} />
          )}
          <div className="flex gap-2">
            <input value={draft.taskTitle} onChange={(e) => patch({ taskTitle: e.target.value })} placeholder="Prochaine tâche (optionnel)" className={field} />
            <input type="date" value={draft.dueDate} onChange={(e) => patch({ dueDate: e.target.value })} className={`${field} w-36`} />
          </div>
          <button
            type="button"
            onClick={apply}
            disabled={pending || (hasOpportunity && draft.stage === "PERDU" && !draft.lossReason.trim())}
            className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {pending ? "Enregistrement…" : "Valider"}
          </button>
        </div>
      )}
      {message && <p className="text-slate-600">{message}</p>}
    </div>
  );
}
