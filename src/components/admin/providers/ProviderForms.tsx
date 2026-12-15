import { AdminActionForm } from "@/components/admin/AdminActionForm";
import {
  cancelPlanChangeAction, cancelSubscriptionAction, changeProviderEmailAction, createOfferLinkAction, deleteProviderAction,
  duplicateProviderAction, editProviderProfile, generateResetLink, schedulePlanChangeAction, setBillingExemptAction,
  setProviderActive, setProviderPassword,
} from "@/lib/admin/providers/actions";
import { SCHEDULABLE_PLANS } from "@/lib/admin/providers/schemas";
import { GLAURA_PLANS, LAURA_OPTIONS, STRIPE_LAURA_CHANNEL_CODES } from "@/lib/pricing/catalog";
import { check, Field, Hidden, input } from "./form-bits";

/** Fields the provider forms need; satisfied by both the list row and the detail record. */
export type ProviderFormInfo = {
  uid: string;
  companyName: string;
  name: string;
  email: string;
  phone: string;
  countryCode: string;
  address: string;
  active: boolean;
};

export function ProfileForms({ p }: { p: ProviderFormInfo }) {
  return (
    <>
      <AdminActionForm action={editProviderProfile} submitLabel="Enregistrer" className="grid gap-3 sm:grid-cols-2">
        <Hidden uid={p.uid} />
        <Field label="Nom du salon"><input name="companyName" defaultValue={p.companyName} required maxLength={120} className={input} /></Field>
        <Field label="Nom du propriétaire"><input name="name" defaultValue={p.name} required maxLength={100} className={input} /></Field>
        <Field label="Indicatif"><input name="countryCode" defaultValue={p.countryCode || "+33"} pattern="\+\d{1,4}" className={input} /></Field>
        <Field label="Téléphone"><input name="phone" defaultValue={p.phone} maxLength={20} className={input} /></Field>
        <div className="sm:col-span-2"><Field label="Adresse"><input name="address" defaultValue={p.address} maxLength={300} className={input} /></Field><p className="mt-1 text-xs text-slate-400">La position sur la carte n’est pas recalculée : modifier l’adresse ne déplace pas le salon.</p></div>
      </AdminActionForm>
      <AdminActionForm action={changeProviderEmailAction} submitLabel="Changer l’email" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
        <Hidden uid={p.uid} />
        <Field label="Nouvel email de connexion"><input name="email" type="email" required defaultValue={p.email} className={`${input} w-72`} /></Field>
      </AdminActionForm>
    </>
  );
}

export function ActivationForm({ uid, active }: { uid: string; active: boolean }) {
  return (
    <AdminActionForm action={setProviderActive} submitLabel={active ? "Désactiver" : "Activer"} danger={active}>
      <Hidden uid={uid} /><input type="hidden" name="enable" value={String(!active)} />
      {active && <label className={check}><input type="checkbox" name="confirm" required />Je confirme la désactivation de ce salon</label>}
    </AdminActionForm>
  );
}

export function PasswordForms({ uid }: { uid: string }) {
  return (
    <>
      <AdminActionForm action={generateResetLink} submitLabel="Générer un lien de réinitialisation"><Hidden uid={uid} /></AdminActionForm>
      <AdminActionForm action={setProviderPassword} submitLabel="Définir le mot de passe" className="border-t border-slate-100 pt-4">
        <Hidden uid={uid} />
        <Field label="Nouveau mot de passe (8 caractères minimum)"><input name="newPassword" type="password" autoComplete="new-password" required minLength={8} className={`${input} sm:w-72`} /></Field>
        <label className={check}><input type="checkbox" name="confirm" required />Je confirme (les sessions ouvertes seront révoquées)</label>
      </AdminActionForm>
    </>
  );
}

/** `pendingPlanChange`: the raw change (detail page), `true` (list: only a flag is loaded), or null/false when none. */
export function BillingForms({ uid, billingExempt, pendingPlanChange }: { uid: string; billingExempt: boolean; pendingPlanChange: unknown }) {
  return (
    <>
      {pendingPlanChange != null && pendingPlanChange !== false && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Changement de formule programmé</p>
          {typeof pendingPlanChange === "object" && <p className="mt-1 break-words font-mono text-xs">{JSON.stringify(pendingPlanChange)}</p>}
          <AdminActionForm action={cancelPlanChangeAction} submitLabel="Annuler le changement" className="mt-3"><Hidden uid={uid} /></AdminActionForm>
        </div>
      )}
      <AdminActionForm action={setBillingExemptAction} submitLabel={billingExempt ? "Retirer l’exemption" : "Exempter de facturation"}>
        <Hidden uid={uid} /><input type="hidden" name="value" value={String(!billingExempt)} />
        <p className="text-sm text-slate-500">Comptes de démo : ignore l’essai, le verrouillage et les relances de paiement. Actuellement : {billingExempt ? "exempté" : "non exempté"}.</p>
      </AdminActionForm>
      <AdminActionForm action={schedulePlanChangeAction} submitLabel="Programmer le changement" className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
        <Hidden uid={uid} />
        <Field label="Formule au prochain renouvellement"><select name="planCode" required className={`${input} w-80`}>{SCHEDULABLE_PLANS.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}</select></Field>
      </AdminActionForm>
      <AdminActionForm action={cancelSubscriptionAction} submitLabel="Résilier l’abonnement" danger className="border-t border-slate-100 pt-4">
        <Hidden uid={uid} />
        <label className={check}><input type="checkbox" name="confirm" required />Résilier à la fin de la période en cours</label>
      </AdminActionForm>
    </>
  );
}

export function OfferLinkForm({ uid }: { uid: string }) {
  return (
    <AdminActionForm action={createOfferLinkAction} submitLabel="Générer un lien de paiement" className="grid gap-3 sm:grid-cols-2">
      <Hidden uid={uid} />
      <Field label="Formule"><select name="planCode" className={input}>{GLAURA_PLANS.filter((g) => g.stripeV3Code).map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</select></Field>
      <Field label="Cadence"><select name="cadence" className={input}><option value="MONTHLY">Mensuel</option><option value="ANNUAL_3X">Annuel (3 paiements)</option><option value="ANNUAL_1X">Annuel (1 paiement)</option></select></Field>
      <Field label="Option Laura IA"><select name="lauraChannels" className={input}>{LAURA_OPTIONS.filter((o) => o.code === "none" || (STRIPE_LAURA_CHANNEL_CODES as readonly string[]).includes(o.code)).map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}</select></Field>
      <Field label="Remise mensuelle (%)"><input name="discountPercent" type="number" min={0} max={90} defaultValue={0} className={input} /></Field>
    </AdminActionForm>
  );
}

export function DuplicateForm({ p }: { p: ProviderFormInfo }) {
  return (
    <AdminActionForm action={duplicateProviderAction} submitLabel="Dupliquer" className="grid gap-3 sm:grid-cols-2">
      <Hidden uid={p.uid} />
      <Field label="Nom du salon"><input name="businessName" defaultValue={p.companyName} required maxLength={120} className={input} /></Field>
      <Field label="Nom du propriétaire"><input name="name" defaultValue={p.name} required maxLength={100} className={input} /></Field>
      <Field label="Email du nouveau compte"><input name="email" type="email" required className={input} /></Field>
      <Field label="Mot de passe (8 caractères minimum)"><input name="password" type="password" autoComplete="new-password" required minLength={8} className={input} /></Field>
      <Field label="Indicatif"><input name="countryCode" defaultValue={p.countryCode || "+33"} pattern="\+\d{1,4}" className={input} /></Field>
      <Field label="Téléphone"><input name="phone" defaultValue={p.phone} maxLength={20} className={input} /></Field>
      <div className="sm:col-span-2"><Field label="Adresse"><input name="address" defaultValue={p.address} maxLength={300} className={input} /></Field></div>
      <label className={check}><input type="checkbox" name="duplicateAgents" />Copier aussi les agents</label>
    </AdminActionForm>
  );
}

export function DeleteForm({ uid, companyName }: { uid: string; companyName: string }) {
  return (
    <AdminActionForm action={deleteProviderAction} submitLabel="Supprimer le prestataire" danger>
      <Hidden uid={uid} />
      <Field label={`Saisissez « ${companyName} » pour confirmer`}><input name="confirmName" required autoComplete="off" className={`${input} sm:w-96`} /></Field>
    </AdminActionForm>
  );
}
