import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [["/admin/services", "Catégories"], ["/admin/services/sous-categories", "Sous-catégories"]] as const;

export function ServicesTabs({ current }: { current: string }) {
  return (
    <nav aria-label="Services" className="flex gap-4 border-b border-slate-200 text-sm">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={cn("-mb-px border-b-2 px-1 pb-2", current === href ? "border-rose-600 font-semibold text-rose-700" : "border-transparent text-slate-500")}>{label}</Link>
      ))}
    </nav>
  );
}
