import { describe, expect, it } from "vitest";
import { formatCount, formatDelta, formatEur, lastDaysRange } from "./dashboard-format";

describe("dashboard formatting", () => {
  it("formats euros and counts, dash for missing", () => {
    expect(formatEur(1234.4).replace(/\s| /g, "")).toBe("1234€");
    expect(formatEur(null)).toBe("—");
    expect(formatCount(12345).replace(/\s| /g, "")).toBe("12345");
    expect(formatCount(undefined)).toBe("—");
    expect(formatCount(NaN)).toBe("—");
  });

  it("computes deltas", () => {
    expect(formatDelta(112, 100)).toBe("+12 %");
    expect(formatDelta(90, 100)).toBe("-10 %");
    expect(formatDelta(5, 0)).toBeNull();
    expect(formatDelta(5, null)).toBeNull();
  });

  it("builds a 30-day range ending yesterday in Paris", () => {
    expect(lastDaysRange(30, new Date("2026-12-15T10:00:00Z"))).toEqual({ from: "2026-11-15", to: "2026-12-14" });
    // 23:30 UTC is already the 16th in Paris
    expect(lastDaysRange(1, new Date("2026-12-15T23:30:00Z"))).toEqual({ from: "2026-12-15", to: "2026-12-15" });
  });
});
