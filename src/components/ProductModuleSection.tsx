import type { FeatureStatus, ProductModule } from "@/lib/product-playbook/types";
import { planLabel } from "@/lib/product-playbook/plans";

const STATUS_STYLE: Record<FeatureStatus, { label: string; className: string }> = {
  LIVE: { label: "Disponible", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  BETA: { label: "Pilote / bêta", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  SOON: { label: "Pas encore — ne pas vendre", className: "bg-slate-100 text-slate-600 ring-slate-300" },
};

function SubHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{children}</h3>;
}

export function ProductModuleSection({ module: m }: { module: ProductModule }) {
  return (
    <section id={m.id} className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs md:p-6">
      <p className="text-xs font-semibold text-rose-600">{m.num} · {m.title}</p>
      <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">{m.hero}</h2>

      <div className="mt-4 rounded-xl border-l-4 border-rose-400 bg-rose-50/60 p-4">
        <SubHeading>Le pitch en 20 secondes</SubHeading>
        <p className="mt-1 text-sm leading-relaxed text-slate-800">« {m.pitch} »</p>
      </div>

      <div className="mt-4">
        <SubHeading>Quand l’utiliser</SubHeading>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {m.whenToPitch.map((w) => (
            <span key={w} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700">{w}</span>
          ))}
        </div>
      </div>

      <div className="mt-5">
        <SubHeading>Fonctionnalités</SubHeading>
        <ul className="mt-2 divide-y divide-slate-100">
          {m.features.map((f) => {
            const status = STATUS_STYLE[f.status];
            return (
              <li key={f.id} className={`py-3 ${f.status === "SOON" ? "opacity-70" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{f.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${status.className}`}>{status.label}</span>
                  <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">{planLabel(f.plans)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">{f.what}</p>
                {f.status !== "SOON" && <p className="mt-0.5 text-sm text-slate-500"><span className="font-medium text-slate-600">Pour elle :</span> {f.benefit}</p>}
                {f.status !== "SOON" && <p className="mt-0.5 text-xs text-slate-400">Où le montrer : {f.where}</p>}
                {f.caveat && <p className="mt-1 text-xs text-amber-800">⚠ {f.caveat}</p>}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div>
          <SubHeading>Démo sur le compte préparé</SubHeading>
          <ol className="mt-2 space-y-1.5">
            {m.demo.map((step, i) => (
              <li key={step} className="flex gap-2 text-sm text-slate-700">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <SubHeading>À ne pas promettre</SubHeading>
          <ul className="mt-2 space-y-1.5">
            {m.dontPromise.map((d) => (
              <li key={d} className="flex gap-2 text-sm text-rose-800"><span aria-hidden>✕</span>{d}</li>
            ))}
          </ul>
        </div>
      </div>

      {m.objections.length > 0 && (
        <div className="mt-5">
          <SubHeading>Questions produit fréquentes</SubHeading>
          <div className="mt-2 space-y-2">
            {m.objections.map((o) => (
              <details key={o.q} className="group rounded-lg border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium text-slate-900">« {o.q} »</summary>
                <p className="mt-2 text-sm text-slate-700">{o.a}</p>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
