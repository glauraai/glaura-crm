import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/access";
import { loadProviderDetail } from "@/lib/admin/providers/detail";
import { providerIdSchema, SCHEDULABLE_PLANS } from "@/lib/admin/providers/schemas";
import {
  cancelPlanChangeAction, cancelSubscriptionAction, changeProviderEmailAction, createOfferLinkAction, deleteProviderAction,
  duplicateProviderAction, editProviderProfile, generateResetLink, manageEmployeeAccessAction, schedulePlanChangeAction,
  setBillingExemptAction, setProviderActive, setProviderPassword,
} from "@/lib/admin/providers/actions";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { GLAURA_PLANS, LAURA_OPTIONS, STRIPE_LAURA_CHANNEL_CODES } from "@/lib/pricing/catalog";
import { salonPageUrl } from "@/lib/onboarding/welcome-email";
import { frenchDate } from "@/lib/crm-format";

export const dynamic = "force-dynamic";

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const check = "flex items-center gap-2 text-sm text-slate-700";

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-950">{title}</h2>{hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}<div className="mt-4 space-y-4">{children}</div></section>;
}
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm text-slate-600">{label}<div className="mt-1">{children}</div></label>;
const Hidden = ({ uid }: { uid: string }) => <input type="hidden" name="providerId" value={uid} />;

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
        <AdminActionForm action={editProviderProfile} submitLabel="Enregistrer" className="grid gap-3 sm:grid-cols-2">
          <Hidden uid={uid} />
          <Field label="Nom du salon"><input name="companyName" defaultValue={p.companyName} required maxLength={120} className={input} /></Field>
          <Field label="Nom du propriétaire"><input name="name" defaultValue={p.name} required maxLength={100} className={input} /></Field>
          <Field label="Indicatif"><input name="countryCode" defaultValue={p.countryCode || "+33"} pattern="\+\d{1,4}" className={input} /></Field>
          <Field label="Téléphone"><input name="phone" defaultValue={p.phone} maxLength={20} className={input} /></Field>
          <div className="sm:col-span-2"><Field label="Adresse"><input name="address" defaultValue={p.address} maxLength={300} className={input} /></Field><p className="mt-1 text-xs text-slate-400">La position sur la carte n’est pas recalculée : modifier l’adresse ne déplace pas le salon.</p></div>
        </AdminActionForm>
        <AdminActionForm action={changeProviderEmailAction} submitLabel="Changer l’email" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <Hidden uid={uid} />
          <Field label="Nouvel email de connexion"><input name="email" type="email" required defaultValue={p.email} className={`${input} w-72`} /></Field>
        </AdminActionForm>
      </Section>

      <Section title="Compte" hint="Désactiver masque le salon des clients et bloque la réservation.">
        <AdminActionForm action={setProviderActive} submitLabel={p.active ? "Désactiver" : "Activer"} danger={p.active}>
          <Hidden uid={uid} /><input type="hidden" name="enable" value={String(!p.active)} />
          {p.active && <label className={check}><input type="checkbox" name="confirm" required />Je confirme la désactivation de ce salon</label>}
        </AdminActionForm>
      </Section>

      <Section title="Mot de passe">
        <AdminActionForm action={generateResetLink} submitLabel="Générer un lien de réinitialisation"><Hidden uid={uid} /></AdminActionForm>
        <AdminActionForm action={setProviderPassword} submitLabel="Définir le mot de passe" className="border-t border-slate-100 pt-4">
          <Hidden uid={uid} />
          <Field label="Nouveau mot de passe (8 caractères minimum)"><input name="newPassword" type="password" autoComplete="new-password" required minLength={8} className={`${input} sm:w-72`} /></Field>
          <label className={check}><input type="checkbox" name="confirm" required />Je confirme (les sessions ouvertes seront révoquées)</label>
        </AdminActionForm>
      </Section>

      <Section title="Accès employés au portail" hint="Identifiants restreints partagés avec l’équipe du salon.">
        {p.access.ok ? (
          <ul className="divide-y divide-slate-100">
            {p.access.items.length === 0 && <li className="py-2 text-sm text-slate-500">Aucun accès.</li>}
            {p.access.items.map((a) => (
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
        ) : <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{p.access.error}</p>}
        <AdminActionForm action={manageEmployeeAccessAction} submitLabel="Créer l’accès" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <Hidden uid={uid} /><input type="hidden" name="action" value="create" />
          <Field label="Email"><input name="email" type="email" required className={`${input} w-64`} /></Field>
          <Field label="Mot de passe"><input name="password" type="password" autoComplete="new-password" required minLength={8} className={`${input} w-56`} /></Field>
        </AdminActionForm>
      </Section>

      <Section title="Abonnement et facturation">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {billingEntries.length === 0 && <p className="text-slate-500">Aucune donnée d’abonnement.</p>}
          {billingEntries.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-slate-400">{k}</dt><dd className="break-words font-mono text-xs text-slate-800">{typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)}</dd></div>)}
        </dl>
        {p.pendingPlanChange != null && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">Changement de formule programmé</p>
            <p className="mt-1 break-words font-mono text-xs">{JSON.stringify(p.pendingPlanChange)}</p>
            <AdminActionForm action={cancelPlanChangeAction} submitLabel="Annuler le changement" className="mt-3"><Hidden uid={uid} /></AdminActionForm>
          </div>
        )}
        <AdminActionForm action={setBillingExemptAction} submitLabel={p.billingExempt ? "Retirer l’exemption" : "Exempter de facturation"} className="border-t border-slate-100 pt-4">
          <Hidden uid={uid} /><input type="hidden" name="value" value={String(!p.billingExempt)} />
          <p className="text-sm text-slate-500">Comptes de démo : ignore l’essai, le verrouillage et les relances de paiement. Actuellement : {p.billingExempt ? "exempté" : "non exempté"}.</p>
        </AdminActionForm>
        <AdminActionForm action={schedulePlanChangeAction} submitLabel="Programmer le changement" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <Hidden uid={uid} />
          <Field label="Formule au prochain renouvellement"><select name="planCode" required className={`${input} w-80`}>{SCHEDULABLE_PLANS.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}</select></Field>
        </AdminActionForm>
        <AdminActionForm action={createOfferLinkAction} submitLabel="Générer un lien de paiement" className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <Hidden uid={uid} />
          <Field label="Formule"><select name="planCode" className={input}>{GLAURA_PLANS.filter((g) => g.stripeV3Code).map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</select></Field>
          <Field label="Cadence"><select name="cadence" className={input}><option value="MONTHLY">Mensuel</option><option value="ANNUAL_3X">Annuel (3 paiements)</option><option value="ANNUAL_1X">Annuel (1 paiement)</option></select></Field>
          <Field label="Option Laura IA"><select name="lauraChannels" className={input}>{LAURA_OPTIONS.filter((o) => o.code === "none" || (STRIPE_LAURA_CHANNEL_CODES as readonly string[]).includes(o.code)).map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}</select></Field>
          <Field label="Remise mensuelle (%)"><input name="discountPercent" type="number" min={0} max={90} defaultValue={0} className={input} /></Field>
        </AdminActionForm>
        <AdminActionForm action={cancelSubscriptionAction} submitLabel="Résilier l’abonnement" danger className="border-t border-slate-100 pt-4">
          <Hidden uid={uid} />
          <label className={check}><input type="checkbox" name="confirm" required />Résilier à la fin de la période en cours</label>
        </AdminActionForm>
      </Section>

      <Section title="Dupliquer le profil" hint="Crée un nouveau compte avec les services (et les agents si coché) de ce salon.">
        <AdminActionForm action={duplicateProviderAction} submitLabel="Dupliquer" className="grid gap-3 sm:grid-cols-2">
          <Hidden uid={uid} />
          <Field label="Nom du salon"><input name="businessName" defaultValue={p.companyName} required maxLength={120} className={input} /></Field>
          <Field label="Nom du propriétaire"><input name="name" defaultValue={p.name} required maxLength={100} className={input} /></Field>
          <Field label="Email du nouveau compte"><input name="email" type="email" required className={input} /></Field>
          <Field label="Mot de passe (8 caractères minimum)"><input name="password" type="password" autoComplete="new-password" required minLength={8} className={input} /></Field>
          <Field label="Indicatif"><input name="countryCode" defaultValue={p.countryCode || "+33"} pattern="\+\d{1,4}" className={input} /></Field>
          <Field label="Téléphone"><input name="phone" defaultValue={p.phone} maxLength={20} className={input} /></Field>
          <div className="sm:col-span-2"><Field label="Adresse"><input name="address" defaultValue={p.address} maxLength={300} className={input} /></Field></div>
          <label className={check}><input type="checkbox" name="duplicateAgents" />Copier aussi les agents</label>
        </AdminActionForm>
      </Section>

      <Section title="Zone dangereuse" hint="Le prestataire est marqué comme supprimé (suppression logique) et disparaît des listes.">
        <AdminActionForm action={deleteProviderAction} submitLabel="Supprimer le prestataire" danger>
          <Hidden uid={uid} />
          <Field label={`Saisissez « ${p.companyName} » pour confirmer`}><input name="confirmName" required autoComplete="off" className={`${input} sm:w-96`} /></Field>
        </AdminActionForm>
      </Section>
    </div>
  );
}
