import type { AppRow, FunnelRow, SourceRow, TrackStats } from "./schema";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
export const WEB_SURFACES = ["marketplace", "salon_site", "embed"] as const;

export type DateRange = { from: string; to: string };

const DAY_MS = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function parsePeriod(raw: string | undefined): Period {
  const n = Number(raw);
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 30;
}

/** Current = last `days` days ending `today` (inclusive); previous = the `days` days right before. */
export function periodRanges(today: string, days: number): { current: DateRange; previous: DateRange } {
  const end = Date.parse(`${today}T00:00:00Z`);
  const curFrom = end - (days - 1) * DAY_MS;
  return {
    current: { from: iso(curFrom), to: today },
    previous: { from: iso(curFrom - days * DAY_MS), to: iso(curFrom - DAY_MS) },
  };
}

export function daysIn(range: DateRange): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${range.from}T00:00:00Z`); t <= Date.parse(`${range.to}T00:00:00Z`); t += DAY_MS) out.push(iso(t));
  return out;
}

const inRange = (d: string, r: DateRange) => d >= r.from && d <= r.to;

export type FunnelTotals = { visitors: number; providerViewed: number; slotsChecked: number; checkoutStarted: number };
const sumFunnel = (rows: FunnelRow[]): FunnelTotals => rows.reduce(
  (a, r) => ({
    visitors: a.visitors + r.visitors, providerViewed: a.providerViewed + r.providerViewed,
    slotsChecked: a.slotsChecked + r.slotsChecked, checkoutStarted: a.checkoutStarted + r.checkoutStarted,
  }),
  { visitors: 0, providerViewed: 0, slotsChecked: 0, checkoutStarted: 0 },
);

/** bookingCreated is emitted on surface "backend" only: it is the overall total, never split per surface. */
export function funnelTotals(rows: FunnelRow[], range: DateRange) {
  const r = rows.filter((x) => inRange(x.day, range));
  return {
    web: sumFunnel(r.filter((x) => (WEB_SURFACES as readonly string[]).includes(x.surface))),
    app: sumFunnel(r.filter((x) => x.surface === "app")),
    bookings: r.reduce((a, x) => a + x.bookingCreated, 0),
  };
}

/** Percent (0-100) of `to` over `from`; null when undefined. */
export function stepConversion(from: number, to: number): number | null {
  return from > 0 ? (to / from) * 100 : null;
}

/** Relative change vs previous period, in %; null when previous is 0. */
export function deltaPct(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

export function funnelSteps(t: FunnelTotals) {
  const keys: [keyof FunnelTotals, string][] = [
    ["visitors", "Visiteurs"], ["providerViewed", "Salon consulté"], ["slotsChecked", "Créneaux vérifiés"], ["checkoutStarted", "Paiement démarré"],
  ];
  return keys.map(([k, label], i) => ({ key: k, label, value: t[k], conversion: i === 0 ? null : stepConversion(t[keys[i - 1][0]], t[k]) }));
}

export type DailyPoint = { day: string; visitors: number; bookings: number };
export function dailyTrend(funnel: FunnelRow[], range: DateRange): DailyPoint[] {
  const map = new Map(daysIn(range).map((d) => [d, { day: d, visitors: 0, bookings: 0 }]));
  for (const r of funnel) {
    const p = map.get(r.day);
    if (p) { p.visitors += r.visitors; p.bookings += r.bookingCreated; }
  }
  return [...map.values()];
}

export type ChannelTotal = { channel: string; visitors: number; bookings: number };
export function channelTotals(rows: SourceRow[], range: DateRange): ChannelTotal[] {
  const m = new Map<string, ChannelTotal>();
  for (const r of rows.filter((x) => inRange(x.day, range))) {
    const t = m.get(r.channel) ?? { channel: r.channel, visitors: 0, bookings: 0 };
    t.visitors += r.visitors; t.bookings += r.bookings; m.set(r.channel, t);
  }
  return [...m.values()].sort((a, b) => b.visitors - a.visitors);
}

export function aiSourceTotals(rows: SourceRow[], range: DateRange) {
  const m = new Map<string, { source: string; visitors: number; bookings: number }>();
  for (const r of rows.filter((x) => x.channel === "ai" && inRange(x.day, range))) {
    const t = m.get(r.source) ?? { source: r.source, visitors: 0, bookings: 0 };
    t.visitors += r.visitors; t.bookings += r.bookings; m.set(r.source, t);
  }
  return [...m.values()].sort((a, b) => b.visitors - a.visitors);
}

export function channelDaily(rows: SourceRow[], range: DateRange, channel?: string) {
  const map = new Map(daysIn(range).map((d) => [d, { day: d, visitors: 0, bookings: 0 }]));
  for (const r of rows) {
    const p = map.get(r.day);
    if (p && (!channel || r.channel === channel)) { p.visitors += r.visitors; p.bookings += r.bookings; }
  }
  return [...map.values()];
}

export type AppDay = { day: string; installs: number; ios: number; android: number };
export function appSummary(rows: AppRow[], range: DateRange) {
  const days = new Map(daysIn(range).map((d) => [d, { day: d, installs: 0, ios: 0, android: 0 } as AppDay]));
  const totals = { installs: { ios: 0, android: 0 }, activeUsers: { ios: 0, android: 0 } };
  for (const r of rows) {
    const d = days.get(r.day);
    if (!d) continue;
    const p = r.platform.toLowerCase() === "ios" ? "ios" : r.platform.toLowerCase() === "android" ? "android" : null;
    if (!p) continue;
    d.installs += r.installs; d[p] += r.activeUsers;
    totals.installs[p] += r.installs; totals.activeUsers[p] += r.activeUsers;
  }
  return { daily: [...days.values()], totals };
}

export function hasAnyData(stats: TrackStats, range: DateRange): boolean {
  return stats.funnel.some((r) => inRange(r.day, range)) || stats.sources.some((r) => inRange(r.day, range)) || stats.app.some((r) => inRange(r.day, range));
}
