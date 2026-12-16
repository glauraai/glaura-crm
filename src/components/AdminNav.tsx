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
    <nav aria-label="Administration plateforme" className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 md:sticky md:top-0 md:h-screen md:w-52 md:shrink-0 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:px-3 md:py-6">
      {TABS.map(([href, label]) => {
        const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("shrink-0 border-b-2 px-3 py-3 text-sm font-medium md:rounded-lg md:border-b-0 md:py-2", active ? "border-rose-600 text-rose-700 md:bg-rose-50" : "border-transparent text-slate-500 hover:text-slate-900 md:hover:bg-slate-50")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
