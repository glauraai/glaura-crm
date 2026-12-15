import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { manageEmployeeAccessAction } from "@/lib/admin/providers/actions";
import type { EmployeeAccessResult } from "@/lib/admin/providers/detail";
import { check, Field, Hidden, input } from "./form-bits";

/** Employee portal accesses (list + update/delete/create forms). Presentational: the caller supplies the loaded accesses. */
export function EmployeeAccessList({ uid, access }: { uid: string; access: EmployeeAccessResult }) {
  return (
    <>
      {access.ok ? (
        <ul className="divide-y divide-slate-100">
          {access.items.length === 0 && <li className="py-2 text-sm text-slate-500">Aucun accès.</li>}
          {access.items.map((a) => (
            <li key={a.id} className="space-y-2 py-3">
              <p className="text-sm font-medium">{a.email} <span className="text-xs font-normal text-slate-400">{a.enabled ? "actif" : "désactivé"}</span></p>
              <AdminActionForm action={manageEmployeeAccessAction} submitLabel="Mettre à jour" className="flex flex-wrap items-end gap-3">
                <Hidden uid={uid} /><input type="hidden" name="action" value="update" /><input type="hidden" name="accessId" value={a.id} />
                <Field label="Email"><input name="email" type="email" required defaultValue={a.email} className={`${input} w-64`} /></Field>
                <Field label="Nouveau mot de passe (optionnel)"><input name="password" type="password" autoComplete="new-password" minLength={8} className={`${input} w-56`} /></Field>
              </AdminActionForm>
              <AdminActionForm action={manageEmployeeAccessAction} submitLabel="Supprimer l’accès" danger className="flex flex-wrap items-center gap-3">
                <Hidden uid={uid} /><input type="hidden" name="action" value="delete" /><input type="hidden" name="accessId" value={a.id} />
                <label className={check}><input type="checkbox" name="confirm" required />Supprimer définitivement cet accès</label>
              </AdminActionForm>
            </li>
          ))}
        </ul>
      ) : <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{access.error}</p>}
      <AdminActionForm action={manageEmployeeAccessAction} submitLabel="Créer l’accès" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
        <Hidden uid={uid} /><input type="hidden" name="action" value="create" />
        <Field label="Email"><input name="email" type="email" required className={`${input} w-64`} /></Field>
        <Field label="Mot de passe"><input name="password" type="password" autoComplete="new-password" required minLength={8} className={`${input} w-56`} /></Field>
      </AdminActionForm>
    </>
  );
}
