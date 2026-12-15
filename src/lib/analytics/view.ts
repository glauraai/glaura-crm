import * as a from "./aggregate";
import type { TrackStats } from "./schema";

export type AnalyticsView = ReturnType<typeof buildAnalyticsView>;

export function buildAnalyticsView(stats: TrackStats, today: string, period: a.Period) {
  const { current, previous } = a.periodRanges(today, period);
  const cur = a.funnelTotals(stats.funnel, current);
  const prev = a.funnelTotals(stats.funnel, previous);
  const appCur = a.appSummary(stats.app, current);
  const appPrev = a.appSummary(stats.app, previous);
  const sum = (t: { ios: number; android: number }) => t.ios + t.android;
  return {
    period, current, previous, generatedAt: stats.generatedAt,
    funnel: {
      web: a.funnelSteps(cur.web), app: a.funnelSteps(cur.app),
      bookings: cur.bookings, bookingsDelta: a.deltaPct(cur.bookings, prev.bookings),
      visitors: cur.web.visitors + cur.app.visitors,
      visitorsDelta: a.deltaPct(cur.web.visitors + cur.app.visitors, prev.web.visitors + prev.app.visitors),
      trend: a.dailyTrend(stats.funnel, current),
    },
    sources: {
      channels: a.channelTotals(stats.sources, current).map((c) => {
        const p = a.channelTotals(stats.sources, previous).find((x) => x.channel === c.channel);
        return { ...c, visitorsDelta: a.deltaPct(c.visitors, p?.visitors ?? 0) };
      }),
      ai: a.aiSourceTotals(stats.sources, current),
      aiTrend: a.channelDaily(stats.sources, current, "ai"),
      trend: a.channelDaily(stats.sources, current),
    },
    app: {
      daily: appCur.daily, totals: appCur.totals,
      installsDelta: a.deltaPct(sum(appCur.totals.installs), sum(appPrev.totals.installs)),
    },
    hasData: a.hasAnyData(stats, current),
  };
}
