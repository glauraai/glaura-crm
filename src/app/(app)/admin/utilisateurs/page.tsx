import Link from "next/link";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { requireAdmin } from "@/lib/access";
import { loadUserList } from "@/lib/admin/users/list";
import { formatEuros } from "@/lib/admin/users/bookings";
import { frenchDate } from "@/lib/crm-format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const input = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const HINTS = {
  name: "Recherche par début de nom complet (ex. « marie d »).",
  email: "Recherche par début d’email (en minuscules).",
  phone: "Recherche par début de numéro ; pas de pagination.",
  none: "Nom (début), email ou téléphone.",
} as const;

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  let list: Awaited<ReturnType<typeof loadUserList>> | null = null;
  let error: string | null = null;
  try {
    list = await loadUserList(sp);
  } catch (err) {
    console.error("[admin-utilisateurs] chargement impossible", err);
    error = "Impossible de charger les clients (Firestore indisponible).";
  }
  const nextHref = list?.nextCursor ? `/admin/utilisateurs?${new URLSearchParams({ ...(list.q ? { q: list.q } : {}), cursor: list.nextCursor })}` : null;
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3"><div>
        <p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p>
        <h1 className="mt-1 text-3xl font-semibold text-slate-950">Utilisateurs</h1>
        <p className="mt-1 text-sm text-slate-500">Clients de l’app et du site Glaura{list?.total != null ? ` · ${list.total.toLocaleString("fr-FR")} comptes` : ""}.</p>
      </div><RefreshBar scope="utilisateurs" fetchedAt={list?.fetchedAt} /></header>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p>}
      {list && (
        <>
          <form action="/admin/utilisateurs" className="flex flex-wrap items-center gap-2">
            <input name="q" defaultValue={list.q} aria-label="Rechercher un client" placeholder="Nom, email, téléphone…" maxLength={100} className={cn(input, "w-72")} />
            <button className={input}>Rechercher</button>
            {list.q && <Link href="/admin/utilisateurs" className="text-sm text-slate-500">Effacer</Link>}
            <span className="text-xs text-slate-400">{HINTS[list.searchKind]}</span>
          </form>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500"><tr>{["Nom", "Email", "Téléphone", "Crédit", "Créé le"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.rows.map((r) => (
                  <tr key={r.uid}>
                    <td className="p-4"><Link href={`/admin/utilisateurs/${r.uid}`} className="font-medium text-slate-950 hover:text-rose-700">{r.name || r.uid}</Link></td>
                    <td className="p-4">{r.email || "—"}</td>
                    <td className="p-4">{r.phone || "—"}</td>
                    <td className="p-4">{r.creditEuros === null ? "—" : formatEuros(r.creditEuros)}</td>
                    <td className="p-4 text-slate-500">{r.createdAtMs ? frenchDate(new Date(r.createdAtMs)) : "—"}</td>
                  </tr>
                ))}
                {list.rows.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-slate-500">Aucun client{list.nextCursor ? " sur cette page" : ""}.</td></tr>}
              </tbody>
            </table>
          </div>
          <nav aria-label="Pagination" className="flex items-center justify-between text-sm text-slate-500">
            <span>{list.rows.length} client(s) affiché(s)</span>
            <span className="flex gap-4">
              {sp.cursor && <Link href={list.q ? `/admin/utilisateurs?${new URLSearchParams({ q: list.q })}` : "/admin/utilisateurs"} className="text-rose-700">⇤ Début</Link>}
              {nextHref && <Link href={nextHref} className="text-rose-700">Suivant →</Link>}
            </span>
          </nav>
        </>
      )}
    </div>
  );
}
