import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { saveCommissionRates } from "@/lib/admin/billing/actions";
import { RATE_KEYS, RATE_LABELS, type CommissionRates } from "@/lib/admin/billing/commission";

const input = "w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-right text-sm";

export function CommissionForm({ rates }: { rates: CommissionRates }) {
  const groups = [...new Set(RATE_KEYS.map((k) => RATE_LABELS[k].group))];
  return (
    <AdminActionForm action={saveCommissionRates} submitLabel="Enregistrer les taux" pendingLabel="Enregistrement…" danger className="space-y-4">
      {groups.map((group) => (
        <fieldset key={group} className="rounded-xl border border-slate-200 bg-white">
          <legend className="ml-4 px-2 text-sm font-semibold text-slate-950">{group}</legend>
          <div className="divide-y divide-slate-100">
            {RATE_KEYS.filter((k) => RATE_LABELS[k].group === group).map((key) => (
              <label key={key} className="flex items-center justify-between gap-4 p-4">
                <span><span className="block text-sm font-medium text-slate-950">{RATE_LABELS[key].title}</span><span className="block text-xs text-slate-500">{RATE_LABELS[key].hint}</span></span>
                <span className="flex items-center gap-2 text-sm text-slate-500">
                  <input name={key} defaultValue={String(rates[key]).replace(".", ",")} inputMode="decimal" required className={input} aria-label={`${RATE_LABELS[key].title} (%)`} />%
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" name="confirm" className="mt-1" />
        <span>Je confirme la modification des commissions en production : les nouvelles réservations utiliseront ces taux, les réservations existantes gardent leur taux.</span>
      </label>
    </AdminActionForm>
  );
}
