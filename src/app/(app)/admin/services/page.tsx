import { requireAdmin } from "@/lib/access";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { loadCategories } from "@/lib/admin/services/cached";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { createCategoryAction } from "@/lib/admin/services/actions";
import { CategoryList, IMAGE_ACCEPT } from "@/components/admin/services/CategoryList";
import { inputClass } from "@/components/admin/services/fields";
import { ServicesTabs } from "@/components/admin/services/ServicesTabs";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ServicesCategoriesPage() {
  await requireAdmin();
  let categories: Awaited<ReturnType<typeof loadCategories>>["data"] | null = null;
  let fetchedAt: number | null = null;
  try {
    ({ data: categories, fetchedAt } = await loadCategories());
  } catch (err) {
    console.error("[admin-services] chargement des catégories impossible", err);
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Services</h1></div><RefreshBar scope="services" fetchedAt={fetchedAt} /></header>
      <ServicesTabs current="/admin/services" />
      {!categories ? (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">Impossible de charger les catégories (Firestore indisponible).</p>
      ) : (
        <>
          <section aria-label="Ajouter une catégorie" className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 font-semibold text-slate-950">Ajouter une catégorie</h2>
            <AdminActionForm action={createCategoryAction} submitLabel="Ajouter" pendingLabel="Ajout…" className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-500">Nom<input name="name" required maxLength={80} className={cn(inputClass, "mt-1 block w-64")} /></label>
              <label className="text-xs text-slate-500">Image (JPEG, PNG, WebP, 1 Mo max)<input type="file" name="image" accept={IMAGE_ACCEPT} className={cn(inputClass, "mt-1 block")} /></label>
            </AdminActionForm>
          </section>
          <CategoryList categories={categories} />
        </>
      )}
    </div>
  );
}
