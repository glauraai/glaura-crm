import { describe, expect, it } from "vitest";
import { addDays, daysBetweenInclusive, isIsoDay, parisDay, parisMidnight, rangeBounds, resolveActivationRange, resolveBookingRange } from "./dates";

describe("dates", () => {
  it("validates ISO days", () => {
    expect(isIsoDay("2026-02-28")).toBe(true);
    expect(isIsoDay("2026-02-30")).toBe(false);
    expect(isIsoDay("26-02-01")).toBe(false);
  });
  it("computes the Paris day across midnight", () => {
    expect(parisDay(new Date("2026-06-14T22:30:00Z"))).toBe("2026-06-15");
    expect(parisDay(new Date("2026-01-14T22:30:00Z"))).toBe("2026-01-14");
  });
  it("finds Paris midnight in winter, summer and on DST days", () => {
    expect(parisMidnight("2026-01-10").toISOString()).toBe("2026-01-09T23:00:00.000Z");
    expect(parisMidnight("2026-07-10").toISOString()).toBe("2026-07-09T22:00:00.000Z");
    expect(parisMidnight("2026-03-29").toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(parisMidnight("2026-03-30").toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(parisMidnight("2026-10-25").toISOString()).toBe("2026-10-24T22:00:00.000Z");
  });
  it("spans 23h/25h days correctly", () => {
    const b = rangeBounds({ from: "2026-03-29", to: "2026-03-29" });
    expect((b.end.getTime() - b.start.getTime()) / 3_600_000).toBe(23);
  });
  it("adds days and counts inclusively", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetweenInclusive("2026-01-01", "2026-01-31")).toBe(31);
  });
  const now = new Date("2026-12-15T10:00:00Z");
  it("resolves presets", () => {
    expect(resolveBookingRange("today", undefined, undefined, now)).toEqual({ ok: true, range: { from: "2026-12-15", to: "2026-12-15" } });
    expect(resolveBookingRange("yesterday", undefined, undefined, now)).toEqual({ ok: true, range: { from: "2026-12-14", to: "2026-12-14" } });
    expect(resolveBookingRange("week", undefined, undefined, now)).toEqual({ ok: true, range: { from: "2026-12-09", to: "2026-12-15" } });
  });
  it("validates custom ranges and caps at 31 days", () => {
    expect(resolveBookingRange("range", "2026-11-15", "2026-12-15", now).ok).toBe(true);
    expect(resolveBookingRange("range", "2026-11-14", "2026-12-15", now)).toMatchObject({ ok: false });
    expect(resolveBookingRange("range", "2026-12-10", "2026-12-01", now)).toMatchObject({ ok: false });
    expect(resolveBookingRange("range", "2026-12-10", "2026-12-20", now)).toMatchObject({ ok: false });
    expect(resolveBookingRange("range", undefined, undefined, now)).toMatchObject({ ok: false });
  });
  it("resolves activation presets ending today and caps custom ranges at 31 days", () => {
    expect(resolveActivationRange("1", undefined, undefined, now)).toEqual({ ok: true, range: { from: "2026-12-15", to: "2026-12-15" } });
    expect(resolveActivationRange("7", undefined, undefined, now)).toEqual({ ok: true, range: { from: "2026-12-09", to: "2026-12-15" } });
    expect(resolveActivationRange("custom", "2026-11-15", "2026-12-15", now).ok).toBe(true);
    expect(resolveActivationRange("custom", "2026-11-14", "2026-12-15", now).ok).toBe(false);
    expect(resolveActivationRange("custom", "2026-12-15", "2026-12-16", now).ok).toBe(false);
  });
});
