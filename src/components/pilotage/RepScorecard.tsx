import { MONTHLY_SIGNATURE_TARGET } from "@/lib/focus/config";
import type { PaceStatus, RepScorecardRow } from "@/lib/focus/scorecard";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<PaceStatus, string> = {
  green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-rose-100 text-rose-700",
};

function Cell({ value, status, hint }: { value: string | number; status?: PaceStatus; hint?: string }) {
  return (
    <div>
      <span className={cn("inline-block rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums", status ? STATUS_STYLE[status] : "text-slate-900")}>
        {value}
      </span>
      {hint ? <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  );
}

const COLUMNS = ["Nouveaux contacts", "R1 programmés", "R1 effectués", "Signatures", "% activité comptes prioritaires"];

function PeriodCells({ card, month }: { card: RepScorecardRow; month: boolean }) {
  const { min, max } = MONTHLY_SIGNATURE_TARGET;
  return (
    <>
      <td className="px-3 py-2"><Cell value={card.newContacts} status={card.newContactsStatus} hint={`attendu ${Math.round(card.expected.newContacts)}`} /></td>
      <td className="px-3 py-2"><Cell value={card.r1Booked} /></td>
      <td className="px-3 py-2"><Cell value={card.r1Done} status={card.r1Status} hint={`attendu ${Math.round(card.expected.r1)}`} /></td>
      <td className="px-3 py-2">
        <Cell
          value={card.signed}
          status={card.signaturesStatus}
          hint={month ? `objectif ${min}–${max} · projeté ${Math.round(card.projectedSignatures)}` : `attendu ${card.expected.signatures.toFixed(1)}`}
        />
      </td>
      <td className="px-3 py-2"><Cell value={`${card.bestAccountSharePct}%`} status={card.focusStatus} hint={`focus ${card.focusSharePct}%`} /></td>
    </>
  );
}

export function RepScorecard({ week, month }: { week: RepScorecardRow[]; month: RepScorecardRow[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-semibold text-slate-950">Scorecard commerciaux — objectif 15–20 signatures / mois</h2>
      <p className="mt-1 text-sm text-slate-500">
        Vert : rythme tenu · orange : à moins de 20 % · rouge : en retard. Hors imports système et notes.
      </p>
      {month.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Aucun commercial actif.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th rowSpan={2} className="px-3 py-2 align-bottom">Commercial</th>
                <th colSpan={5} className="border-l border-slate-200 px-3 py-1">Semaine en cours</th>
                <th colSpan={5} className="border-l border-slate-200 px-3 py-1">Cumul du mois</th>
              </tr>
              <tr className="text-[11px] font-medium text-slate-500">
                {[...COLUMNS, ...COLUMNS].map((c, i) => (
                  <th key={i} className={cn("px-3 py-1", i % 5 === 0 && "border-l border-slate-200")}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {month.map((m) => {
                const w = week.find((x) => x.userId === m.userId) ?? m;
                return (
                  <tr key={m.userId}>
                    <td className="px-3 py-2 font-medium text-slate-900">{m.name}</td>
                    <PeriodCells card={w} month={false} />
                    <PeriodCells card={m} month />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
