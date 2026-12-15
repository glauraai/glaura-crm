import { refreshAdminCache } from "@/lib/admin/cache-actions";
import type { RefreshScope } from "@/lib/admin/cache-scopes";
import { freshnessLabel } from "@/lib/admin/cache";

/** "Actualiser" button (clears the page's cached data) + how old the displayed data is. */
export function RefreshBar({ scope, fetchedAt }: { scope: RefreshScope; fetchedAt?: number | null }) {
  const label = freshnessLabel(fetchedAt);
  return (
    <form action={refreshAdminCache} className="flex items-center gap-3 text-xs text-slate-500">
      <input type="hidden" name="scope" value={scope} />
      {label && <span>{label}</span>}
      <button className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Actualiser</button>
    </form>
  );
}
