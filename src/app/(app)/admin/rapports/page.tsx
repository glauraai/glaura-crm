import { requireAdmin } from "@/lib/access";
import { parseReportParams } from "@/lib/admin/reports/search-params";
import { ActivationView } from "@/components/admin/reports/ActivationView";
import { BookingsView } from "@/components/admin/reports/BookingsView";
import { ProvidersView } from "@/components/admin/reports/ProvidersView";
import { ReportTabs } from "@/components/admin/reports/ReportTabs";
import { SalonsView } from "@/components/admin/reports/SalonsView";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const params = parseReportParams(await searchParams);
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <header>
        <p className="text-sm font-medium text-rose-600">Revenus &amp; plateforme</p>
        <h1 className="mt-1 text-3xl font-semibold text-slate-950">Rapports</h1>
      </header>
      <ReportTabs active={params.tab} />
      {params.tab === "reservations" && <BookingsView params={params} />}
      {params.tab === "activation" && <ActivationView params={params} />}
      {params.tab === "prestataires" && <ProvidersView params={params} />}
      {params.tab === "activite" && <SalonsView params={params} />}
    </div>
  );
}
