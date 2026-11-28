import { leadProvenance, type ProvenanceLead } from "@/lib/lead-provenance";

export function LeadProvenance({ lead }: { lead: ProvenanceLead }) {
  const { label, detail, url, acquisition } = leadProvenance(lead);
  return (
    <span className="inline-flex flex-col items-start gap-1 text-sm">
      {url ? <a href={url} target="_blank" rel="noreferrer" className="relative z-10 font-medium text-violet-700 hover:underline" aria-label={`Voir la source : ${label}`}>{label} ↗</a> : <span className="font-medium text-slate-700">{label}</span>}
      {detail && <span className="text-xs text-slate-500">{detail}</span>}
      {acquisition && (
        <span
          title={acquisition.detail ?? undefined}
          className={
            acquisition.channel === "ADS"
              ? "inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200"
              : "inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
          }
        >
          {acquisition.label}
        </span>
      )}
    </span>
  );
}
