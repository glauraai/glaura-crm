import Link from "next/link";
import { RefreshBar } from "@/components/admin/RefreshBar";
import { requireAdmin } from "@/lib/access";
import { CommissionForm } from "@/components/admin/billing/CommissionForm";
import { loadCommissionView, loadSubscriptionsOverview } from "@/lib/admin/billing/data";
import { formatEuros } from "@/lib/admin/billing/subscriptions-logic";
import { frenchDate } from "@/lib/crm-format";

export const dynamic = "force-dynamic";

const card = "rounded-xl border border-slate-200 bg-white p-5";
const SUB_STATUS_LABEL: Record<string, string> = { past_due: "Paiement en retard", unpaid: "Impayé" };
const STATUS_LABEL: Record<string, string> = { paid: "Payée", open: "Ouverte", void: "Annulée", uncollectible: "Irrécouvrable" };

async function safe<T>(label: string, fn: () => Promise<T>): Promise<{ data: T | null; error: string | null }> {
  try {
    return { data: await fn(), error: null };
  } catch (err) {
    console.error(`[admin-facturation] ${label}`, err);
    return { data: null, error: `Impossible de charger ${label}.` };
  }
}

export default async function BillingPage() {
  await requireAdmin();
  const [commission, subs] = await Promise.all([
    safe("les taux de commission", loadCommissionView),
    safe("les abonnements", loadSubscriptionsOverview),
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-10 p-4 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Facturation</h1></div><RefreshBar scope="facturation" fetchedAt={commission.data && subs.data ? Math.min(commission.data.fetchedAt, subs.data.fetchedAt) : (commission.data ?? subs.data)?.fetchedAt} /></header>

      <section aria-labelledby="commission" className="space-y-4">
        <div><h2 id="commission" className="text-xl font-semibold text-slate-950">Taux de commission</h2><p className="text-sm text-slate-500">Utilisés pour calculer la commission des nouvelles réservations (par formule et origine).</p></div>
        {commission.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{commission.error}</p>}
        {commission.data && (
          <>
            {!commission.data.exists && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Aucun document de commission : les valeurs affichées sont les valeurs par défaut du calcul. L’enregistrement crée <code>commission/{commission.data.docId}</code>.</p>}
            <CommissionForm rates={commission.data.rates} />
          </>
        )}
      </section>

      <section aria-labelledby="abonnements" className="space-y-4">
        <div><h2 id="abonnements" className="text-xl font-semibold text-slate-950">Abonnements</h2><p className="text-sm text-slate-500">Payants (actifs, hors plan gratuit), en échec (paiement en retard, impayé ou compte restreint), gratuits (plan Free ou prestataire exempté), en essai. Abonnements Stripe en mode test exclus. Lecture seule.</p></div>
        {subs.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{subs.error}</p>}
        {subs.data && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className={card}><p className="text-sm text-slate-500">Payants</p><p className="mt-1 text-2xl font-semibold text-slate-950">{subs.data.summary.buckets.paying.toLocaleString("fr-FR")}</p></div>
              <div className={`${card} ${subs.data.summary.buckets.failing > 0 ? "border-rose-300 bg-rose-50" : ""}`}><p className={`text-sm ${subs.data.summary.buckets.failing > 0 ? "text-rose-700" : "text-slate-500"}`}>En échec</p><p className={`mt-1 text-2xl font-semibold ${subs.data.summary.buckets.failing > 0 ? "text-rose-700" : "text-slate-950"}`}>{subs.data.summary.buckets.failing.toLocaleString("fr-FR")}</p></div>
              <div className={card}><p className="text-sm text-slate-500">Gratuits</p><p className="mt-1 text-2xl font-semibold text-slate-950">{subs.data.summary.buckets.free.toLocaleString("fr-FR")}</p><p className="mt-1 text-xs text-slate-500">dont {subs.data.summary.buckets.freeExempt.toLocaleString("fr-FR")} exemptés</p></div>
              <div className={card}><p className="text-sm text-slate-500">En essai</p><p className="mt-1 text-2xl font-semibold text-slate-950">{subs.data.summary.buckets.trialing.toLocaleString("fr-FR")}</p></div>
              <div className={card}><p className="text-sm text-slate-500">MRR estimé (HT)</p><p className="mt-1 text-2xl font-semibold text-slate-950">{formatEuros(subs.data.summary.mrrCents)}</p><p className="mt-1 text-xs text-slate-500">Prix catalogue × abonnements payants ; hors remises, options et plans sans prix connu ({subs.data.summary.unpricedCount}).</p></div>
            </div>
            <h3 className="pt-2 text-lg font-semibold text-slate-950">Abonnements en échec</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500"><tr>{["Prestataire", "Formule", "Statut"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {subs.data.summary.failing.map((r) => (
                    <tr key={r.providerId}>
                      <td className="p-4"><Link href={`/admin/prestataires/${r.providerId}`} className="font-medium text-rose-700">{r.companyName || r.providerId}</Link></td>
                      <td className="p-4 text-slate-500">{r.planName || r.planCode || "—"}</td>
                      <td className="p-4">{SUB_STATUS_LABEL[r.status] ?? (r.status || "—")}{r.accountRestricted && <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-800">Compte restreint{r.restrictedReason ? ` : ${r.restrictedReason}` : ""}</span>}</td>
                    </tr>
                  ))}
                  {subs.data.summary.failing.length === 0 && <tr><td colSpan={3} className="p-8 text-center text-slate-500">Aucun abonnement en échec.</td></tr>}
                </tbody>
              </table>
            </div>
            <h3 className="pt-2 text-lg font-semibold text-slate-950">Gratuits <span className="text-base font-normal text-slate-500">· {subs.data.summary.free.length}</span></h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500"><tr>{["Prestataire", "Formule", "Pourquoi gratuit", "Statut"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {subs.data.summary.free.map((r) => (
                    <tr key={r.providerId}>
                      <td className="p-4"><Link href={`/admin/prestataires/${r.providerId}`} className="font-medium text-rose-700">{r.companyName || r.providerId}</Link></td>
                      <td className="p-4 text-slate-500">{r.planName || r.planCode || "—"}</td>
                      <td className="p-4">{r.billingExempt
                        ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Exempté par un admin</span>
                        : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">Formule gratuite</span>}</td>
                      <td className="p-4 text-slate-500">{r.status === "trialing" ? "En essai" : "Actif"}</td>
                    </tr>
                  ))}
                  {subs.data.summary.free.length === 0 && <tr><td colSpan={4} className="p-8 text-center text-slate-500">Aucun abonnement gratuit.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500"><tr>{["Formule", "Abonnés", "dont essai", "Prix HT / mois", "MRR estimé", "Prestataires"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {subs.data.summary.groups.map((g) => (
                    <tr key={g.planCode} className="align-top">
                      <td className="p-4 font-medium text-slate-950">{g.planName}<p className="text-xs font-normal text-slate-500">{g.planCode}</p></td>
                      <td className="p-4">{g.count}</td><td className="p-4">{g.trialing}</td>
                      <td className="p-4">{g.priceCents === null ? <span className="text-slate-400">inconnu</span> : formatEuros(g.priceCents)}</td>
                      <td className="p-4">{g.priceCents === null ? "—" : formatEuros(g.mrrCents)}</td>
                      <td className="max-w-md p-4"><div className="flex flex-wrap gap-x-3 gap-y-1">{g.providers.map((p) => <Link key={p.providerId} href={`/admin/prestataires/${p.providerId}`} className="text-rose-700">{p.companyName || p.providerId}</Link>)}</div></td>
                    </tr>
                  ))}
                  {subs.data.summary.groups.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-500">Aucun abonnement actif.</td></tr>}
                </tbody>
              </table>
            </div>
            <h3 className="pt-2 text-lg font-semibold text-slate-950">Dernières factures</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500"><tr>{["Date", "Prestataire", "Montant", "Statut", "Motif"].map((t) => <th key={t} className="p-4 font-medium">{t}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {subs.data.invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="p-4 text-slate-500">{frenchDate(i.paidAt ?? i.createdAt)}</td>
                      <td className="p-4"><Link href={`/admin/prestataires/${i.providerId}`} className="font-medium text-rose-700">{subs.data!.names[i.providerId] || i.providerId}</Link></td>
                      <td className="p-4">{formatEuros(i.amountPaidCents)}</td>
                      <td className="p-4">{STATUS_LABEL[i.status] ?? i.status}{i.refunded && <span className="ml-2 text-xs text-amber-700">remboursée</span>}{i.disputed && <span className="ml-2 text-xs text-rose-700">litige</span>}</td>
                      <td className="p-4 text-slate-500">{i.billingReason ?? "—"}</td>
                    </tr>
                  ))}
                  {subs.data.invoices.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-slate-500">Aucune facture synchronisée.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
