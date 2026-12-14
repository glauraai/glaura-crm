import { redirect } from "next/navigation";
import { isManagerOrAdmin, requireMember } from "@/lib/access";
import { parsePeriod, periodRanges } from "@/lib/analytics/aggregate";
import { fetchTrackStats } from "@/lib/analytics/client";
import { buildAnalyticsView } from "@/lib/analytics/view";
import { AnalyticsPage, type AnalyticsState } from "@/components/analytics/AnalyticsView";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireMember();
  if (!isManagerOrAdmin(user)) redirect("/dashboard");
  const period = parsePeriod((await searchParams).period);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  const { current, previous } = periodRanges(today, period);
  const result = await fetchTrackStats(previous.from, current.to);
  let state: AnalyticsState;
  if (result.status === "unavailable") state = { kind: "unavailable", reason: result.reason };
  else {
    const view = buildAnalyticsView(result.stats, today, period);
    state = view.hasData ? { kind: "ok", view } : { kind: "empty" };
  }
  return <AnalyticsPage state={state} period={period} />;
}
