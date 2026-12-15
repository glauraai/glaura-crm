import { buttonClass, inputClass } from "./ui";

/** GET form (no client JS): submits the hidden params plus the two dates. */
export function RangeForm({ hidden, from, to, max, min, submitLabel = "Appliquer" }: { hidden: Record<string, string>; from?: string; to?: string; max: string; min?: string; submitLabel?: string }) {
  return (
    <form method="get" action="/admin/rapports" className="flex flex-wrap items-end gap-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="text-sm text-slate-600">Du<input type="date" name="du" defaultValue={from} min={min} max={max} required className={`${inputClass} ml-2`} /></label>
      <label className="text-sm text-slate-600">Au<input type="date" name="au" defaultValue={to} min={min} max={max} required className={`${inputClass} ml-2`} /></label>
      <button type="submit" className={buttonClass}>{submitLabel}</button>
    </form>
  );
}
