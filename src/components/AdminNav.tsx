"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  ["/admin", "Tableau de bord"],
  ["/admin/prestataires", "Prestataires"],
  ["/admin/utilisateurs", "Utilisateurs"],
  ["/admin/rapports", "Rapports"],
  ["/admin/services", "Services"],
  ["/admin/contenu", "Contenu"],
  ["/admin/facturation", "Facturation"],
] as const;

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Administration plateforme" className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 md:px-8">
      {TABS.map(([href, label]) => {
        const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("shrink-0 border-b-2 px-3 py-3 text-sm font-medium", active ? "border-rose-600 text-rose-700" : "border-transparent text-slate-500 hover:text-slate-900")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
