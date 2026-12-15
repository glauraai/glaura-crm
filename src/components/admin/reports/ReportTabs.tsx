import Link from "next/link";
import { TABS, type TabId } from "@/lib/admin/reports/search-params";
import { reportHref } from "@/lib/admin/reports/href";
import { cn } from "@/lib/utils";

export function ReportTabs({ active }: { active: TabId }) {
  return (
    <nav aria-label="Rapports" className="flex gap-1 overflow-x-auto border-b border-slate-200">
      {TABS.map(([id, label]) => (
        <Link key={id} href={reportHref({ tab: id === "reservations" ? undefined : id })} aria-current={active === id ? "page" : undefined}
          className={cn("shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium", active === id ? "border-rose-600 text-rose-700" : "border-transparent text-slate-500 hover:text-slate-900")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
