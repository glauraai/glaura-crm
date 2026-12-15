import { expect, it } from "vitest";
import { statsFixture as s } from "./fixture";
import * as a from "./aggregate";

const { current, previous } = a.periodRanges("2026-12-14", 7);

it("computes ranges and parses period", () => {
  expect(current).toEqual({ from: "2026-12-08", to: "2026-12-14" });
  expect(previous).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  expect(a.parsePeriod("90")).toBe(90);
  expect(a.parsePeriod("5")).toBe(30);
  expect(a.parsePeriod(undefined)).toBe(30);
});
it("splits web vs app and totals bookings from backend", () => {
  const t = a.funnelTotals(s.funnel, current);
  expect(t.web).toEqual({ visitors: 150, providerViewed: 85, slotsChecked: 35, checkoutStarted: 17 });
  expect(t.app.visitors).toBe(30);
  expect(t.bookings).toBe(12);
  expect(a.funnelTotals(s.funnel, previous).bookings).toBe(5);
});
it("conversion and delta handle zero", () => {
  expect(a.stepConversion(200, 50)).toBe(25);
  expect(a.stepConversion(0, 5)).toBeNull();
  expect(a.deltaPct(150, 100)).toBe(50);
  expect(a.deltaPct(5, 0)).toBeNull();
  const steps = a.funnelSteps(a.funnelTotals(s.funnel, current).web);
  expect(steps[0].conversion).toBeNull();
  expect(steps[1].conversion).toBeCloseTo((85 / 150) * 100);
});
it("daily trend covers every day of the range", () => {
  const d = a.dailyTrend(s.funnel, current);
  expect(d).toHaveLength(7);
  expect(d.at(-1)).toEqual({ day: "2026-12-14", visitors: 170, bookings: 12 });
  expect(d[0].visitors).toBe(0);
});
it("channels, AI sources and app", () => {
  expect(a.channelTotals(s.sources, current)[0]).toEqual({ channel: "search", visitors: 80, bookings: 4 });
  expect(a.aiSourceTotals(s.sources, current)).toEqual([
    { source: "chatgpt", visitors: 20, bookings: 2 }, { source: "perplexity", visitors: 5, bookings: 0 },
  ]);
  expect(a.channelDaily(s.sources, current, "ai").at(-1)?.visitors).toBe(20);
  const app = a.appSummary(s.app, current);
  expect(app.totals.installs).toEqual({ ios: 9, android: 3 });
  expect(app.daily.at(-1)).toMatchObject({ installs: 10, ios: 40, android: 15 });
});
it("hasAnyData is range-scoped", () => {
  expect(a.hasAnyData(s, current)).toBe(true);
  expect(a.hasAnyData({ ...s, funnel: [], sources: [], app: [] }, current)).toBe(false);
});
