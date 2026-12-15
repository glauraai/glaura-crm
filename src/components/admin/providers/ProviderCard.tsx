import Link from "next/link";
import { frenchDate } from "@/lib/crm-format";
import type { ProviderRow } from "@/lib/admin/providers/list-logic";
import { salonPageUrl } from "@/lib/onboarding/welcome-email";
import { cn } from "@/lib/utils";
import { ActionDialog } from "./ActionDialog";
import { EmployeeAccessLoader } from "./EmployeeAccessLoader";
import { ExpandableCard } from "./ExpandableCard";
import { Icon, type IconName } from "./icons";
import { ActivationForm, BillingForms, DeleteForm, DuplicateForm, OfferLinkForm, PasswordForms, ProfileForms } from "./ProviderForms";

const btn = "underline-offset-2 hover:underline";

function Avatar({ row }: { row: ProviderRow }) {
  const label = row.companyName || row.name || row.uid;
  if (row.profileImg) {
    // eslint-disable-next-line @next/next/no-img-element -- remote provider photos, arbitrary hosts
    return <img src={row.profileImg} alt="" className="size-12 shrink-0 rounded-full bg-slate-100 object-cover" loading="lazy" />;
  }
  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  return <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-rose-100 text-sm font-semibold text-rose-700">{initials}</span>;
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-400">{label}</dt><dd className={cn("break-words text-sm text-slate-800", mono && "font-mono text-xs")}>{value || "—"}</dd></div>;
}

function Action({ icon, label, title, subtitle, danger, children }: { icon: IconName; label: string; title: string; subtitle: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <ActionDialog
      trigger={<><Icon name={icon} className="size-3.5" /><span className={btn}>{label}</span></>}
      triggerClassName={danger ? "text-rose-700 hover:text-rose-800" : undefined}
      title={title}
      subtitle={subtitle}
    >
      {children}
    </ActionDialog>
  );
}

export function ProviderCard({ row, crmSalonId }: { row: ProviderRow; crmSalonId?: string }) {
  const name = row.companyName || row.name || row.uid;
  const phone = row.phone || "—";
  const header = (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar row={row} />
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-950">{name}</p>
          {row.email && <p className="truncate text-sm text-slate-500">{row.email}</p>}
          {row.phone && <p className="truncate text-sm text-slate-500">{row.phone}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Action icon="plan" label="Plan" title="Plan et facturation" subtitle={name}><BillingForms uid={row.uid} billingExempt={row.billingExempt} pendingPlanChange={row.hasPendingPlanChange} /></Action>
        <Action icon="link" label="Lien d’abonnement" title="Lien d’abonnement" subtitle={name}><OfferLinkForm uid={row.uid} /></Action>
        <Action icon="lock" label="Mot de passe" title="Mot de passe" subtitle={name}><PasswordForms uid={row.uid} /></Action>
        <Action icon="users" label="Accès employés" title="Accès employés au portail" subtitle={name}><EmployeeAccessLoader uid={row.uid} /></Action>
        <Action icon="power" label={row.active ? "Désactiver" : "Activer"} title={row.active ? "Désactiver le salon" : "Activer le salon"} subtitle={name}><ActivationForm uid={row.uid} active={row.active} /></Action>
        <Action icon="copy" label="Dupliquer" title="Dupliquer le profil" subtitle={name}><DuplicateForm p={{ ...row, phone: row.localPhone }} /></Action>
        <Action icon="trash" label="Supprimer" title="Supprimer le prestataire" subtitle={name} danger><DeleteForm uid={row.uid} companyName={row.companyName} /></Action>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", row.active ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700")}>{row.active ? "Actif" : "Inactif"}</span>
      </div>
    </div>
  );
  return (
    <ExpandableCard header={header} className={row.active ? "border-slate-200" : "border-rose-200"}>
      <div className="grid gap-5 sm:grid-cols-3">
        <section><h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">Personnel</h3><dl className="space-y-2"><Detail label="Nom" value={row.name} /><Detail label="Email" value={row.email} /><Detail label="Téléphone" value={phone === "—" ? "" : phone} /></dl></section>
        <section><h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">Activité</h3><dl className="space-y-2"><Detail label="Salon" value={row.companyName} /><Detail label="Adresse" value={row.address} /><Detail label="ID" value={row.uid} mono /></dl></section>
        <section><h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">Compte</h3><dl className="space-y-2"><Detail label="Créé le" value={row.createdAtMs ? frenchDate(new Date(row.createdAtMs)) : ""} /><Detail label="Statut" value={row.active ? "Actif" : "Inactif"} /><Detail label="Formule" value={[row.planLabel, row.stripeStatus].filter(Boolean).join(" · ")} /></dl></section>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-sm">
        <ActionDialog trigger={<><Icon name="pencil" className="size-3.5" /><span className={btn}>Modifier le profil</span></>} title="Modifier le profil" subtitle={name}>
          <ProfileForms p={{ ...row, phone: row.localPhone }} />
        </ActionDialog>
        <Link href={`/admin/prestataires/${row.uid}`} className="text-slate-600 underline-offset-2 hover:underline">Fiche complète</Link>
        {crmSalonId && <Link href={`/salons/${crmSalonId}`} className="text-rose-700">Fiche CRM</Link>}
        {row.slug && <a href={salonPageUrl(row.slug)} target="_blank" rel="noreferrer" className="text-rose-700">Page publique ↗</a>}
      </div>
    </ExpandableCard>
  );
}
