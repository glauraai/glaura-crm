import Link from "next/link";
import { signOut } from "@/auth";
import { canAccessInstagram, canAccessOutbound, isAdmin, isInstagramOnly, isManagerOrAdmin, roleWorkspaceLabel } from "@/lib/access";

export function Sidebar({ user }: { user: { name?: string | null; email?: string | null; role?: string; outboundAccess?: boolean } }) {
  const admin = isAdmin(user);
  const manager = isManagerOrAdmin(user);
  type NavLink = [href: string, label: string, icon: string];
  type Section = { title: string; links: NavLink[] };
  const flatLinks = [
    ["/dashboard", "Aujourd’hui", "◷"],
    ...(manager ? [["/ma-liste", "Ma liste", "★"]] : []),
    ...(manager ? [["/pilotage", "Pilotage", "◫"]] : []),
    ...(manager ? [["/analytics", "Analytics", "▤"]] : []),
    ["/taches", manager ? "Suivi des actions" : "Mes tâches", "✓"],
    ["/suggestions", "Suggestions IA", "✦"],
    ["/prospection", "Prospection", "⌕"],
    ["/tournees", "Tournées", "⚑"],
    ["/salons", "Salons et suivi", "▤"],
    ["/tarifs", "Tarifs & Paiement", "€"],
    ["/remuneration", manager ? "Commissions & Paie" : "Ma rémunération", "◈"],
    ["/playbook", "Playbook", "☰"],
    ["/liens", "Liens utiles", "⧉"],
    ["/instagram", "Messagerie Instagram", "◎"],
    ["/instagram/compte", "Mon Instagram", "@"],
    ...(manager ? [["/whatsapp", "Messagerie WhatsApp", "◉"]] : []),
    ...(canAccessInstagram(user) ? [["/automatisations", "Automatisations", "⟳"], ["/outbound", "Outbound Insta", "➤"]] : canAccessOutbound(user) ? [["/outbound", "Outbound Insta", "➤"]] : []),
    ...(manager ? [["/modeles", "Modèles d’email", "✉"]] : []),
    ...(admin ? [["/onboarding", "Création de comptes salons", "↗"], ["/administration", "Équipe et accès", "⚙"], ["/admin", "Revenus & plateforme", "⌘"]] : []),
  ] as NavLink[];
  const instagramLinks: NavLink[] = [["/instagram", "Messagerie Instagram", "◎"], ["/instagram/compte", "Mon Instagram", "@"], ["/whatsapp", "Messagerie WhatsApp", "◉"], ["/automatisations", "Automatisations", "⟳"], ["/outbound", "Outbound Insta", "➤"]];
  const instagramOnly = isInstagramOnly(user);
  // Admins see the menu grouped into sections; the Instagram login sees only its section; everyone else keeps the flat list.
  const sections = instagramOnly ? [{ title: "Instagram", links: instagramLinks }] : !admin ? [{ title: "", links: flatLinks }] : ([
    { title: "", links: [["/dashboard", "Aujourd’hui", "◷"]] },
    { title: "Ventes", links: [
      ["/ma-liste", "Ma liste", "★"],
      ["/taches", "Suivi des actions", "✓"],
      ["/suggestions", "Suggestions IA", "✦"],
      ["/prospection", "Prospection", "⌕"],
      ["/tournees", "Tournées", "⚑"],
      ["/salons", "Salons et suivi", "▤"],
      ["/tarifs", "Tarifs & Paiement", "€"],
      ["/remuneration", "Commissions & Paie", "◈"],
    ] },
    { title: "Instagram", links: instagramLinks },
    { title: "Ressources", links: [
      ["/playbook", "Playbook", "☰"],
      ["/liens", "Liens utiles", "⧉"],
      ["/modeles", "Modèles d’email", "✉"],
    ] },
    { title: "Numbers", links: [["/pilotage", "Pilotage équipe", "◫"], ["/analytics", "Analytics", "▥"], ["/admin", "Revenus & plateforme", "⌘"]] },
    { title: "Comptes", links: [["/onboarding", "Création de comptes salons", "↗"], ["/administration", "Équipe et accès", "⚙"]] },
  ] satisfies Section[] as Section[]).filter((section) => section.links.length > 0);

  return <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white p-2 lg:w-60 lg:p-4"><Link href={instagramOnly ? "/instagram" : "/dashboard"} className="mb-4 mt-1 flex shrink-0 items-center gap-3 px-1"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-lg font-bold text-white">G</span><span className="hidden text-lg font-semibold tracking-tight text-slate-950 lg:inline">Glaura <span className="text-slate-400">CRM</span></span></Link><nav aria-label="Navigation principale" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1">{sections.map((section, i) => <div key={section.title} className={i > 0 ? "mt-3 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0" : undefined}>{section.title && <p className="mb-1 hidden px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 lg:block">{section.title}</p>}{section.links.map(([href, label, icon]) => <Link key={href} href={href} title={label} className="flex min-h-9 shrink-0 items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"><span aria-hidden className="w-5 shrink-0 text-center text-base">{icon}</span><span className="hidden truncate lg:inline">{label}</span></Link>)}</div>)}</nav><div className="mt-3 shrink-0 border-t border-slate-100 pt-3"><div className="mb-2 hidden px-3 lg:block"><p className="truncate text-sm font-medium text-slate-900">{user.name ?? user.email}</p><p className="mt-0.5 text-xs text-slate-400">{roleWorkspaceLabel(user.role)}</p></div><form action={async () => { "use server"; await signOut({ redirectTo: "/login" }); }}><button title="Se déconnecter" className="w-full rounded-lg px-3 py-1.5 text-left text-sm text-slate-500 hover:bg-slate-100"><span aria-hidden>↪</span><span className="ml-3 hidden lg:inline">Se déconnecter</span></button></form></div></aside>;
}
