import { requireMember } from "@/lib/access";
import { PlaybookTabs } from "@/components/PlaybookTabs";
import { ProductModuleSection } from "@/components/ProductModuleSection";
import { PlaybookSearch } from "@/components/PlaybookSearch";
import { productSearchDocs } from "@/lib/product-playbook/search";
import { DIFFERENTIATORS, NEVER_PROMISE, PRODUCT_MODULES } from "@/lib/product-playbook/content";
import { planColumns } from "@/lib/product-playbook/plans";

const PRODUCT_QUICK_QUESTIONS = [
  "Est-ce que Shopify est disponible pour un salon ?",
  "Le marketing est inclus dans l'offre Indépendante ?",
  "Comment le salon connecte son WhatsApp ?",
  "La caisse est certifiée NF525 ?",
];

export default async function ProductPlaybookPage() {
  await requireMember();
  const columns = planColumns();
  const matrixFeatures = PRODUCT_MODULES.flatMap((m) => m.features.filter((f) => f.status !== "SOON").map((f) => ({ ...f, module: m.title })));

  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-8">
        <h1 className="text-lg font-semibold text-slate-950">Playbook produit</h1>
        <PlaybookTabs active="produit" />
      </div>

      <div className="mx-auto flex w-full max-w-6xl gap-8 p-4 md:p-8">
        <aside className="sticky top-6 hidden h-fit w-52 shrink-0 lg:block" aria-label="Sommaire">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Modules</p>
          <nav className="flex flex-col gap-0.5">
            {PRODUCT_MODULES.map((m) => (
              <a key={m.id} href={`#${m.id}`} className="rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-rose-50 hover:text-rose-700">
                <span className="mr-1.5 text-xs tabular-nums text-slate-400">{m.num}</span>{m.title}
              </a>
            ))}
            <a href="#offres" className="mt-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-rose-50">Qui a quoi ?</a>
            <a href="#differences" className="rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-rose-50">Glaura vs concurrents</a>
            <a href="#jamais" className="rounded-md px-2 py-1.5 text-sm text-rose-700 hover:bg-rose-50">À ne jamais promettre</a>
          </nav>
        </aside>

        <main className="min-w-0 flex-1 space-y-6">
          <PlaybookSearch
            scope="produit"
            docs={productSearchDocs(PRODUCT_MODULES)}
            quickQuestions={PRODUCT_QUICK_QUESTIONS}
            placeholder="Pose ta question : « Shopify c'est dispo ? », « Laura répond sur WhatsApp ? »…"
          />

          <header className="rounded-2xl bg-slate-950 p-6 text-white">
            <p className="text-sm font-medium text-rose-300">Ce que tu vends, concrètement</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">Attire. Convertis. Fidélise.</h2>
            <p className="mt-2 max-w-3xl text-sm text-slate-300">
              Glaura transforme les vidéos du salon en rendez-vous, répond à ses messages avec Laura et fait revenir ses clientes.
              Pour chaque module : le pitch à dire, les fonctionnalités avec leur statut réel, la démo et ce qu’il ne faut jamais promettre.
              Ne montre que ce qui est marqué <span className="font-semibold text-emerald-300">Disponible</span>.
            </p>
          </header>

          {PRODUCT_MODULES.map((m) => <ProductModuleSection key={m.id} module={m} />)}

          <section id="offres" className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs md:p-6">
            <h2 className="text-xl font-semibold text-slate-950">Qui a quoi ?</h2>
            <p className="mt-1 text-sm text-slate-500">Prix HT issus de la grille officielle (page Tarifs). Fonctionnalités disponibles ou en pilote uniquement.</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left">
                    <th className="py-2 pr-3 font-medium text-slate-500">Fonctionnalité</th>
                    {columns.map((c) => (
                      <th key={c.key} className="px-2 py-2 text-center font-medium text-slate-900">
                        {c.label}<span className="block text-xs font-normal text-slate-500">{c.price}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrixFeatures.map((f) => (
                    <tr key={f.id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 text-slate-800">{f.name}{f.status === "BETA" && <span className="ml-1 text-xs text-amber-700">(pilote)</span>}</td>
                      {columns.map((c) => (
                        <td key={c.key} className="px-2 py-2 text-center">{f.plans.includes(c.key) ? <span className="text-emerald-600" aria-label="inclus">●</span> : <span className="text-slate-300" aria-label="non inclus">–</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="differences" className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs md:p-6">
            <h2 className="text-xl font-semibold text-slate-950">Glaura vs Planity / Treatwell</h2>
            <p className="mt-1 text-sm text-slate-500">Positionne Glaura en complément, jamais en dénigrant l’outil actuel du salon.</p>
            <dl className="mt-4 divide-y divide-slate-100">
              {DIFFERENTIATORS.map((d) => (
                <div key={d.topic} className="grid gap-1 py-3 md:grid-cols-[10rem_1fr_1fr] md:gap-4">
                  <dt className="text-sm font-semibold text-slate-900">{d.topic}</dt>
                  <dd className="text-sm text-slate-800"><span className="text-xs font-semibold text-rose-600">Glaura · </span>{d.glaura}</dd>
                  <dd className="text-sm text-slate-500"><span className="text-xs font-semibold">Concurrents · </span>{d.competitors}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="jamais" className="scroll-mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 md:p-6">
            <h2 className="text-xl font-semibold text-rose-900">À ne jamais promettre</h2>
            <ul className="mt-3 space-y-1.5">
              {NEVER_PROMISE.map((p) => <li key={p} className="flex gap-2 text-sm text-rose-900"><span aria-hidden>✕</span>{p}</li>)}
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
}
