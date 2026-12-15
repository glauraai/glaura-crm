import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/access";
import { loadUserDetail } from "@/lib/admin/users/detail";
import { deleteCustomerAction, grantCreditsAction } from "@/lib/admin/users/actions";
import { formatEuros } from "@/lib/admin/users/bookings";
import { MAX_GRANT_EUROS, MAX_REASON_LENGTH, MIN_REASON_LENGTH, userIdSchema } from "@/lib/admin/users/schemas";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { BookingsTable } from "@/components/admin/users/BookingsTable";
import { frenchDate } from "@/lib/crm-format";

export const dynamic = "force-dynamic";

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-950">{title}</h2>{hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}<div className="mt-4 space-y-4">{children}</div></section>;
}

export default async function UserDetailPage({ params }: { params: Promise<{ uid: string }> }) {
  await requireAdmin();
  const parsed = userIdSchema.safeParse((await params).uid);
  if (!parsed.success) notFound();
  const uid = parsed.data;
  const u = await loadUserDetail(uid);
  if (!u) notFound();
  // New key per render: a double submit of this rendered form reuses it, so the backend credits once.
  const idempotencyKey = `${uid}_${randomUUID()}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
      <header>
        <Link href="/admin/utilisateurs" className="text-sm text-slate-500 hover:text-slate-900">← Utilisateurs</Link>
        <h1 className="mt-1 text-3xl font-semibold text-slate-950">{u.name || u.email || uid}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {u.deleted && <span className="text-rose-700">Supprimé · </span>}
          {u.email || "sans email"}{u.phone ? ` · ${u.phone}` : ""}{u.createdAtMs ? ` · créé le ${frenchDate(new Date(u.createdAtMs))}` : ""} · <span className="font-mono text-xs">{uid}</span>
        </p>
      </header>

      <Section title="Crédits">
        <p className="text-sm text-slate-700">
          Solde : <span className="font-semibold">{u.creditEuros === null ? "—" : formatEuros(u.creditEuros)}</span>
          {u.creditPoints !== null && <span className="text-slate-400"> ({u.creditPoints.toLocaleString("fr-FR")} points)</span>}
        </p>
        {!u.deleted && (
          <AdminActionForm action={grantCreditsAction} submitLabel="Accorder le crédit" className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="userId" value={uid} />
            <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
            <label className="block text-sm text-slate-600">Montant (€, max {MAX_GRANT_EUROS})
              <input name="amountEuros" inputMode="decimal" required pattern="\d+([.,]\d{1,2})?" placeholder="10" list="grant-presets" className={`${input} mt-1`} />
              <datalist id="grant-presets"><option value="5" /><option value="10" /><option value="20" /></datalist>
            </label>
            <label className="block text-sm text-slate-600 sm:col-span-2">Motif (visible dans l’app du client)
              <input name="reason" required minLength={MIN_REASON_LENGTH} maxLength={MAX_REASON_LENGTH} placeholder="Ex. geste commercial après une annulation" className={`${input} mt-1`} />
            </label>
          </AdminActionForm>
        )}
        {u.credit.items.length > 0 && (
          <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
            {u.credit.items.slice(0, 20).map((c) => (
              <li key={c.id} className="flex justify-between gap-4 py-2">
                <span>{c.title}{c.subtitle && <span className="text-slate-400"> · {c.subtitle}</span>}<span className="text-slate-400">{c.createdAtMs ? ` · ${frenchDate(new Date(c.createdAtMs))}` : ""}</span></span>
                <span className={c.euroDelta < 0 ? "text-rose-700" : "text-emerald-700"}>{c.euroDelta > 0 ? "+" : ""}{formatEuros(c.euroDelta)}</span>
              </li>
            ))}
          </ul>
        )}
        {u.credit.truncated && <p className="text-xs text-amber-700">Historique limité aux 100 mouvements lus : certains peuvent manquer.</p>}
      </Section>

      <Section title={`Réservations (${u.bookings.rows.length})`} hint="Réservations rattachées par user_id ou userInfo.id, plus récentes d’abord.">
        <BookingsTable userId={uid} bookings={u.bookings.rows} truncated={u.bookings.truncated} />
      </Section>

      {!u.deleted && (
        <Section title="Zone dangereuse" hint="Suppression logique : le client est marqué supprimé (isDeleted) et disparaît de la liste. Son compte de connexion n’est pas désactivé.">
          <AdminActionForm action={deleteCustomerAction} submitLabel="Supprimer le client" danger>
            <input type="hidden" name="userId" value={uid} />
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="confirm" required />Je confirme la suppression de ce client</label>
          </AdminActionForm>
        </Section>
      )}
    </div>
  );
}
