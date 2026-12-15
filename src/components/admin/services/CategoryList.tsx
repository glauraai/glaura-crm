import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { moveCategoryAction, setCategoryActiveAction, updateCategoryAction } from "@/lib/admin/services/actions";
import type { CategoryRow } from "@/lib/admin/services/types";
import { cn } from "@/lib/utils";
import { ghostButton, inputClass } from "./fields";

const ACCEPT = "image/jpeg,image/png,image/webp";

function Mini({ action, label, fields, disabled }: { action: Parameters<typeof AdminActionForm>[0]["action"]; label: string; fields: Record<string, string>; disabled?: boolean }) {
  return (
    <AdminActionForm action={action} submitLabel={label} pendingLabel="…" className={cn("space-y-1", disabled && "pointer-events-none opacity-40")}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </AdminActionForm>
  );
}

export function CategoryList({ categories }: { categories: CategoryRow[] }) {
  if (categories.length === 0) return <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Aucune catégorie.</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
      {categories.map((c, i) => (
        <li key={c.id} className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-4">
            {c.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.imageUrl} alt="" className="h-14 w-14 rounded-lg border border-slate-200 object-cover" />
            ) : (
              <div className="grid h-14 w-14 place-items-center rounded-lg bg-slate-100 text-xs text-slate-400">Aucune</div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-950">{c.name}</p>
              <p className="text-xs text-slate-500">Position {i + 1} · {c.serviceCount.toLocaleString("fr-FR")} service(s)</p>
            </div>
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", c.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>{c.isActive ? "Active" : "Inactive"}</span>
            <div className="flex items-start gap-2">
              <Mini action={moveCategoryAction} label="↑ Monter" fields={{ categoryId: c.id, direction: "up" }} disabled={i === 0} />
              <Mini action={moveCategoryAction} label="↓ Descendre" fields={{ categoryId: c.id, direction: "down" }} disabled={i === categories.length - 1} />
              <Mini action={setCategoryActiveAction} label={c.isActive ? "Désactiver" : "Activer"} fields={{ categoryId: c.id, active: String(!c.isActive) }} />
            </div>
          </div>
          <details>
            <summary className={cn(ghostButton, "inline-block cursor-pointer")}>Modifier</summary>
            <AdminActionForm action={updateCategoryAction} submitLabel="Enregistrer" pendingLabel="Enregistrement…" className="mt-3 flex flex-wrap items-end gap-3">
              <input type="hidden" name="categoryId" value={c.id} />
              <label className="text-xs text-slate-500">Nom<input name="name" defaultValue={c.name} required maxLength={80} className={cn(inputClass, "mt-1 block w-64")} /></label>
              <label className="text-xs text-slate-500">Nouvelle image (JPEG, PNG, WebP, 1 Mo max)<input type="file" name="image" accept={ACCEPT} className={cn(inputClass, "mt-1 block")} /></label>
            </AdminActionForm>
          </details>
        </li>
      ))}
    </ul>
  );
}

export { ACCEPT as IMAGE_ACCEPT };
