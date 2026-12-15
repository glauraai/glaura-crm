import Link from "next/link";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { addSubcategoryAction, approveSubcategoryAction, deleteSubcategoryAction, rejectSubcategoryAction, renameSubcategoryAction } from "@/lib/admin/services/actions";
import type { CleanupPlan } from "@/lib/admin/services/cleanup";
import type { CategoryGroup } from "@/lib/admin/services/search";
import type { SubcategoryRow } from "@/lib/admin/services/types";
import { frenchDate } from "@/lib/crm-format";
import { cn } from "@/lib/utils";
import { ghostButton, inputClass } from "./fields";

export function PendingRequests({ requests }: { requests: SubcategoryRow[] }) {
  if (requests.length === 0) return null;
  return (
    <section aria-label="Demandes en attente" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="font-semibold text-slate-950">Demandes en attente ({requests.length})</h2>
      {requests.map((r) => (
        <div key={r.id} className="space-y-3 rounded-lg bg-white p-4">
          <div>
            <p className="font-medium text-slate-950">{r.name}</p>
            <p className="text-xs text-slate-500">Catégorie : {r.categoryName || "—"} · Demandée par {r.requestedUserName || "—"}{r.requestedAtMs ? ` le ${frenchDate(new Date(r.requestedAtMs))}` : ""}</p>
          </div>
          <div className="flex flex-wrap items-start gap-4">
            <AdminActionForm action={approveSubcategoryAction} submitLabel="Approuver" pendingLabel="…">
              <input type="hidden" name="subcategoryId" value={r.id} />
            </AdminActionForm>
            <AdminActionForm action={rejectSubcategoryAction} submitLabel="Rejeter" pendingLabel="…" danger className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="subcategoryId" value={r.id} />
              <input name="reason" required minLength={3} maxLength={500} placeholder="Motif du rejet" aria-label="Motif du rejet" className={cn(inputClass, "w-64")} />
            </AdminActionForm>
          </div>
        </div>
      ))}
    </section>
  );
}

export function DeletePanel({ sub, plan, href }: { sub: { id: string; name: string }; plan: CleanupPlan; href: string }) {
  const { services, agents, subcategory } = plan.counts;
  return (
    <section aria-label="Suppression" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
      <h2 className="font-semibold text-rose-900">Supprimer « {sub.name} »</h2>
      <ul className="list-disc pl-5 text-sm text-rose-900">
        <li>{services} service(s) seront supprimés (suppression logique).</li>
        <li>{agents} agent(s) seront nettoyés (categorySubcategories et subcategoryServices).</li>
        <li>{subcategory === "delete" ? "Aucun service lié : la sous-catégorie sera supprimée." : "Des services sont liés : la sous-catégorie sera seulement désactivée."}</li>
      </ul>
      <AdminActionForm action={deleteSubcategoryAction} submitLabel="Supprimer définitivement" pendingLabel="Suppression…" danger className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="subcategoryId" value={sub.id} />
        <label className="text-xs text-rose-900">Saisissez « {sub.name} » pour confirmer<input name="confirmName" required autoComplete="off" className={cn(inputClass, "mt-1 block w-64")} /></label>
      </AdminActionForm>
      <Link href={href} className="text-sm text-slate-600 underline">Annuler</Link>
    </section>
  );
}

export function SubcategoryTree({ groups, deleteHref }: { groups: CategoryGroup[]; deleteHref: (id: string) => string }) {
  if (groups.length === 0) return <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Aucune catégorie ni sous-catégorie.</p>;
  return (
    <div className="space-y-3">
      {groups.map(({ category, subcategories }) => (
        <details key={category.id} className="rounded-xl border border-slate-200 bg-white" open={subcategories.length > 0 && groups.length <= 3}>
          <summary className="cursor-pointer p-4 font-medium text-slate-950">{category.name} <span className="text-sm font-normal text-slate-500">· {subcategories.length} sous-catégorie(s)</span></summary>
          <div className="space-y-3 border-t border-slate-100 p-4">
            {subcategories.map((s) => (
              <div key={s.id} className="flex flex-wrap items-start gap-3">
                <p className="w-56 pt-2 text-sm text-slate-900">{s.name}{!s.isActive && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Inactive</span>}</p>
                <AdminActionForm action={renameSubcategoryAction} submitLabel="Renommer" pendingLabel="…" className="flex items-center gap-2">
                  <input type="hidden" name="subcategoryId" value={s.id} />
                  <input name="name" defaultValue={s.name} required maxLength={80} aria-label={`Nouveau nom de ${s.name}`} className={cn(inputClass, "w-48")} />
                </AdminActionForm>
                <Link href={deleteHref(s.id)} className={cn(ghostButton, "text-rose-700")}>Supprimer…</Link>
              </div>
            ))}
            <AdminActionForm action={addSubcategoryAction} submitLabel="Ajouter" pendingLabel="…" className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <input type="hidden" name="categoryId" value={category.id} />
              <input name="name" required maxLength={80} placeholder="Nouvelle sous-catégorie" aria-label={`Nouvelle sous-catégorie de ${category.name}`} className={cn(inputClass, "w-64")} />
            </AdminActionForm>
          </div>
        </details>
      ))}
    </div>
  );
}
