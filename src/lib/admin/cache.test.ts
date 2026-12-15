import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", async () => (await import("@/test/next-cache-mock")).nextCacheMock.module);

import { nextCacheMock } from "@/test/next-cache-mock";
import { bookingDayPolicy, cached, cachedLoaded, dayClass, freshnessLabel, invalidateAdmin, reportPolicy, TAGS, TTL } from "./cache";

beforeEach(() => nextCacheMock.reset());

describe("TTL selection (Europe/Paris)", () => {
  it("treats the Paris day as today until local midnight (winter, UTC+1)", () => {
    expect(dayClass("2026-12-14", new Date("2026-12-14T22:59:59Z"))).toBe("live"); // 23:59:59 Paris
    expect(dayClass("2026-12-14", new Date("2026-12-14T23:00:00Z"))).toBe("past"); // 00:00 on the 15th
  });
  it("handles summer time (UTC+2)", () => {
    expect(dayClass("2026-07-14", new Date("2026-07-14T21:59:59Z"))).toBe("live");
    expect(dayClass("2026-07-14", new Date("2026-07-14T22:00:00Z"))).toBe("past");
  });
  it("booking days: past 30 days, today 1 hour with the today tag", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    expect(bookingDayPolicy("2026-12-14", now)).toMatchObject({ cls: "past", ttl: TTL.bookingsPastDay, tags: [TAGS.bookings] });
    expect(bookingDayPolicy("2026-12-15", now)).toMatchObject({ cls: "live", ttl: TTL.live, tags: [TAGS.bookings, TAGS.bookingsToday] });
  });
  it("reports: range ending before today 7 days, including today or open-ended 1 hour", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    expect(reportPolicy("2026-12-14", now)).toMatchObject({ ttl: 7 * 86400 });
    expect(reportPolicy("2026-12-15", now)).toMatchObject({ ttl: 3600 });
    expect(reportPolicy(null, now)).toMatchObject({ ttl: 3600 });
  });
});

describe("cached / cachedLoaded", () => {
  it("stores a successful result once, with ttl, tags and a fetchedAt stamp", async () => {
    const run = vi.fn().mockResolvedValue({ n: 1 });
    const a = await cached(run, ["k"], { ttl: 60, tags: ["admin:x"] });
    const b = await cached(run, ["k"], { ttl: 60, tags: ["admin:x"] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
    expect(a).toMatchObject({ data: { n: 1 }, fetchedAt: expect.any(Number) });
    expect(nextCacheMock.calls[0]).toMatchObject({ revalidate: 60, tags: ["admin:x"], keyParts: ["admin", "k"] });
  });
  it("does not cache thrown errors", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(1);
    await expect(cached(run, ["k"], { ttl: 1, tags: [] })).rejects.toThrow("down");
    expect(nextCacheMock.store.size).toBe(0);
    expect((await cached(run, ["k"], { ttl: 1, tags: [] })).data).toBe(1);
  });
  it("does not cache {ok:false} results and returns them as {ok:false}", async () => {
    const run = vi.fn().mockResolvedValueOnce({ ok: false, error: "nope" }).mockResolvedValue({ ok: true, data: "fine" });
    expect(await cachedLoaded(run, ["k"], { ttl: 1, tags: [] })).toEqual({ ok: false, error: "nope" });
    expect(nextCacheMock.store.size).toBe(0);
    expect(await cachedLoaded(run, ["k"], { ttl: 1, tags: [] })).toMatchObject({ ok: true, data: "fine" });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("invalidateAdmin expires tagged entries only, deduplicates, and never throws", async () => {
    await cached(async () => 1, ["a"], { ttl: 1, tags: [TAGS.users] });
    await cached(async () => 2, ["b"], { ttl: 1, tags: [TAGS.services] });
    invalidateAdmin([TAGS.users, TAGS.users]);
    expect(nextCacheMock.updateTag).toHaveBeenCalledTimes(1);
    expect(nextCacheMock.store.size).toBe(1);
    vi.spyOn(console, "error").mockImplementation(() => {});
    nextCacheMock.updateTag.mockImplementation(() => { throw new Error("not in a server action"); });
    expect(() => invalidateAdmin([TAGS.counts])).not.toThrow();
  });
});

describe("freshnessLabel", () => {
  it("formats the age", () => {
    const now = 10_000_000_000;
    expect(freshnessLabel(null, now)).toBeNull();
    expect(freshnessLabel(now - 30_000, now)).toContain("à l’instant");
    expect(freshnessLabel(now - 5 * 60_000, now)).toBe("Données mises à jour il y a 5 min");
    expect(freshnessLabel(now - 3 * 3_600_000, now)).toBe("Données mises à jour il y a 3 h");
  });
});
