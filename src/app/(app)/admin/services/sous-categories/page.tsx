import { requireAdmin } from "@/lib/access";
import { groupSubcategories, normalizeQuery } from "@/lib/admin/services/search";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { loadCategories, loadSubcategories } from "@/lib/admin/services/cached";
import { getSubcategory, planDeletion, searchServices } from "@/lib/admin/services/store";
import { DeletePanel, PendingRequests, SubcategoryTree } from "@/components/admin/services/SubcategoryTree";
import { ServicesTabs } from "@/components/admin/services/ServicesTabs";
import { inputClass } from "@/components/admin/services/fields";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
const BASE = "/admin/services/sous-categories";

async function load(q: string, deleteId: string | undefined) {
  try {
    const [{ data: categories, fetchedAt: catAt }, { data: subs, fetchedAt: subAt }] = await Promise.all([loadCategories(), loadSubcategories()]);
    const requests = subs.filter((s) => s.status === "requested").sort((a, b) => b.createdAtMs - a.createdAtMs);
    const groups = groupSubcategories(categories, subs, q);
    const services = q ? await searchServices(q, categories, subs) : [];
    const target = deleteId ? await getSubcategory(deleteId) : null;
    const plan = target ? await planDeletion(target.id) : null;
    return { fetchedAt: Math.min(catAt, subAt), categories, subs, requests, groups, services, target, plan };
  } catch (err) {
    console.error("[admin-services] chargement des sous-catégories impossible", err);
    return null;
  }
}

export default async function SubcategoriesPage({ searchParams }: { searchParams: Promise<{ q?: string; supprimer?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = normalizeQuery(sp.q);
  const data = await load(q, sp.supprimer);
  if (!data) return <div className="mx-auto max-w-6xl p-4 md:p-8"><p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">Impossible de charger les sous-catégories (Firestore indisponible).</p></div>;
  const { fetchedAt, categories, subs, requests, groups, services, target, plan } = data;
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const subName = new Map(subs.map((s) => [s.id, s.name]));
  const hrefQ = q ? `?q=${encodeURIComponent(q)}` : "";
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Services</h1></div><RefreshBar scope="services" fetchedAt={fetchedAt} /></header>
      <ServicesTabs current={BASE} />
      <form action={BASE} className="flex gap-2">
        <input name="q" defaultValue={q} aria-label="Rechercher" placeholder="Catégorie, sous-catégorie ou service…" maxLength={100} className={cn(inputClass, "w-80")} />
        <button className={inputClass}>Rechercher</button>
      </form>
      {target && plan && <DeletePanel sub={target} plan={plan} href={`${BASE}${hrefQ}`} />}
      {sp.supprimer && !target && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">Sous-catégorie introuvable.</p>}
      <PendingRequests requests={requests} />
      <SubcategoryTree groups={groups} deleteHref={(id) => `${BASE}?${new URLSearchParams({ ...(q ? { q } : {}), supprimer: id })}`} />
      {q && (
        <section aria-label="Services liés">
          <h2 className="mb-2 font-semibold text-slate-950">Services liés ({services.length})</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500"><tr>{["Service", "Catégorie", "Sous-catégorie"].map((t) => <th key={t} className="p-3 font-medium">{t}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {services.map((s) => <tr key={s.id}><td className="p-3">{s.name || s.id}</td><td className="p-3 text-slate-600">{catName.get(s.categoryId) ?? "—"}</td><td className="p-3 text-slate-600">{subName.get(s.subcategoryId) ?? "—"}</td></tr>)}
                {services.length === 0 && <tr><td colSpan={3} className="p-6 text-center text-slate-500">Aucun service.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
