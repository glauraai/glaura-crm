import { describe, expect, it } from "vitest";
import { addBusinessMinutes } from "./business-hours";

const iso = (d: Date) => d.toISOString();

describe("addBusinessMinutes", () => {
  it("adds within the same day (winter, UTC+1)", () => {
    // Tue 2026-12-15 10:00 Paris = 09:00Z
    expect(iso(addBusinessMinutes(new Date("2026-12-15T09:00:00Z"), 60))).toBe("2026-12-15T10:00:00.000Z");
  });

  it("rolls Saturday 18:30 + 60 min to Monday 09:30", () => {
    // Sat 2026-12-19 18:30 Paris = 17:30Z ; Mon 2026-12-21 09:30 Paris = 08:30Z
    expect(iso(addBusinessMinutes(new Date("2026-12-19T17:30:00Z"), 60))).toBe("2026-12-21T08:30:00.000Z");
  });

  it("treats a Sunday arrival as Monday 09:00 start", () => {
    // Sun 2026-12-20 12:00Z + 60 -> Mon 10:00 Paris = 09:00Z
    expect(iso(addBusinessMinutes(new Date("2026-12-20T12:00:00Z"), 60))).toBe("2026-12-21T09:00:00.000Z");
  });

  it("starts at opening time for early-morning arrivals", () => {
    // Tue 06:00 Paris (05:00Z) + 30 -> 09:30 Paris (08:30Z)
    expect(iso(addBusinessMinutes(new Date("2026-12-15T05:00:00Z"), 30))).toBe("2026-12-15T08:30:00.000Z");
  });

  it("rolls evening arrivals to next day opening", () => {
    // Tue 20:00 Paris (19:00Z) + 60 -> Wed 10:00 Paris (09:00Z)
    expect(iso(addBusinessMinutes(new Date("2026-12-15T19:00:00Z"), 60))).toBe("2026-12-16T09:00:00.000Z");
  });

  it("ends exactly at closing time without rolling", () => {
    // Tue 18:00 Paris + 60 -> 19:00 Paris (18:00Z)
    expect(iso(addBusinessMinutes(new Date("2026-12-15T17:00:00Z"), 60))).toBe("2026-12-15T18:00:00.000Z");
  });

  it("spans several days and skips Sunday", () => {
    // Sat 09:00 Paris + 11 business hours (660 min): Sat 10h, Mon 1h -> Mon 10:00 Paris (09:00Z)
    expect(iso(addBusinessMinutes(new Date("2026-12-19T08:00:00Z"), 660))).toBe("2026-12-21T09:00:00.000Z");
  });

  it("returns the same instant for 0 minutes", () => {
    const d = new Date("2026-12-20T12:00:00Z");
    expect(iso(addBusinessMinutes(d, 0))).toBe(iso(d));
  });

  it("does not mutate its input", () => {
    const d = new Date("2026-12-19T17:30:00Z");
    addBusinessMinutes(d, 60);
    expect(iso(d)).toBe("2026-12-19T17:30:00.000Z");
  });

  describe("DST", () => {
    it("handles spring forward (Sun 2027-03-28): Sat 18:30 CET + 60 -> Mon 09:30 CEST", () => {
      // Sat 2027-03-27 18:30 CET = 17:30Z ; Mon 2027-03-29 09:30 CEST = 07:30Z
      expect(iso(addBusinessMinutes(new Date("2027-03-27T17:30:00Z"), 60))).toBe("2027-03-29T07:30:00.000Z");
    });

    it("handles fall back (Sun 2026-10-25): Sat 18:30 CEST + 60 -> Mon 09:30 CET", () => {
      // Sat 2026-10-24 18:30 CEST = 16:30Z ; Mon 2026-10-26 09:30 CET = 08:30Z
      expect(iso(addBusinessMinutes(new Date("2026-10-24T16:30:00Z"), 60))).toBe("2026-10-26T08:30:00.000Z");
    });

    it("uses summer offset on a normal summer day", () => {
      // Tue 2026-07-14 10:00 CEST = 08:00Z + 90 -> 11:30 CEST = 09:30Z
      expect(iso(addBusinessMinutes(new Date("2026-07-14T08:00:00Z"), 90))).toBe("2026-07-14T09:30:00.000Z");
    });

    it("spans the spring transition with a multi-day wait", () => {
      // Fri 2027-03-26 17:00 CET (16:00Z) + 3h: Fri 2h -> Sat 09:00+1h => Sat 10:00 CET (09:00Z)
      expect(iso(addBusinessMinutes(new Date("2027-03-26T16:00:00Z"), 180))).toBe("2027-03-27T09:00:00.000Z");
      // Sat 2027-03-27 18:00 CET (17:00Z) + 2h: Sat 1h -> Mon 1h => Mon 10:00 CEST (08:00Z)
      expect(iso(addBusinessMinutes(new Date("2027-03-27T17:00:00Z"), 120))).toBe("2027-03-29T08:00:00.000Z");
    });
  });
});
