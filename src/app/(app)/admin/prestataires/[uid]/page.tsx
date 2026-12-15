import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/access";
import { loadProviderDetail } from "@/lib/admin/providers/detail";
import { providerIdSchema } from "@/lib/admin/providers/schemas";
import { EmployeeAccessList } from "@/components/admin/providers/EmployeeAccessList";
import { ActivationForm, BillingForms, DeleteForm, DuplicateForm, OfferLinkForm, PasswordForms, ProfileForms } from "@/components/admin/providers/ProviderForms";
import { salonPageUrl } from "@/lib/onboarding/welcome-email";
import { frenchDate } from "@/lib/crm-format";

export const dynamic = "force-dynamic";

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-950">{title}</h2>{hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}<div className="mt-4 space-y-4">{children}</div></section>;
}

export default async function ProviderDetailPage({ params }: { params: Promise<{ uid: string }> }) {
  await requireAdmin();
  const parsed = providerIdSchema.safeParse((await params).uid);
  if (!parsed.success) notFound();
  const uid = parsed.data;
  const p = await loadProviderDetail(uid);
  if (!p) notFound();

  const billingEntries = Object.entries(p.billing).filter(([k]) => k !== "pendingPlanChange");
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <header>
        <Link href="/admin/prestataires" className="text-sm text-slate-500 hover:text-slate-900">← Prestataires</Link>
        <h1 className="mt-1 text-3xl font-semibold text-slate-950">{p.companyName || p.name || uid}</h1>
        <p className="mt-1 text-sm text-slate-500">
          <span className={p.deleted ? "text-rose-700" : p.active ? "text-emerald-700" : "text-rose-700"}>{p.deleted ? "Supprimé" : p.active ? "Actif" : "Inactif"}</span>
          {" · "}{p.email || "sans email"}{p.createdAtMs ? ` · créé le ${frenchDate(new Date(p.createdAtMs))}` : ""} · <span className="font-mono text-xs">{uid}</span>
        </p>
        <p className="mt-2 flex gap-4 text-sm">
          {p.salon && <Link href={`/salons/${p.salon.id}`} className="text-rose-700">Fiche CRM ({p.salon.name})</Link>}
          {p.slug && <a href={salonPageUrl(p.slug)} target="_blank" rel="noreferrer" className="text-rose-700">Page publique ↗</a>}
        </p>
      </header>

      <Section title="Profil">
        <ProfileForms p={{ ...p, uid }} />
      </Section>

      <Section title="Compte" hint="Désactiver masque le salon des clients et bloque la réservation.">
        <ActivationForm uid={uid} active={p.active} />
      </Section>

      <Section title="Mot de passe">
        <PasswordForms uid={uid} />
      </Section>

      <Section title="Accès employés au portail" hint="Identifiants restreints partagés avec l’équipe du salon.">
        <EmployeeAccessList uid={uid} access={p.access} />
      </Section>

      <Section title="Abonnement et facturation">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {billingEntries.length === 0 && <p className="text-slate-500">Aucune donnée d’abonnement.</p>}
          {billingEntries.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-slate-400">{k}</dt><dd className="break-words font-mono text-xs text-slate-800">{typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)}</dd></div>)}
        </dl>
        <BillingForms uid={uid} billingExempt={p.billingExempt} pendingPlanChange={p.pendingPlanChange} />
        <div className="border-t border-slate-100 pt-4"><OfferLinkForm uid={uid} /></div>
      </Section>

      <Section title="Dupliquer le profil" hint="Crée un nouveau compte avec les services (et les agents si coché) de ce salon.">
        <DuplicateForm p={{ ...p, uid }} />
      </Section>

      <Section title="Zone dangereuse" hint="Le prestataire est marqué comme supprimé (suppression logique) et disparaît des listes.">
        <DeleteForm uid={uid} companyName={p.companyName} />
      </Section>
    </div>
  );
}
