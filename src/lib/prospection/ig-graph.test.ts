import { afterEach, describe, expect, it, vi } from "vitest";
import { businessDiscovery, igGraphUsagePct, parseGraphUsagePct, quotaGuardThresholdPct } from "./ig-graph";

const config = { token: "t", userId: "1" };

function graphResponse(headers: Record<string, string>, body: unknown = { business_discovery: { username: "salon" } }) {
  return new Response(JSON.stringify(body), { status: 200, headers });
}

describe("parseGraphUsagePct", () => {
  it("returns the highest of call_count / total_cputime / total_time from X-App-Usage", () => {
    const headers = new Headers({ "x-app-usage": JSON.stringify({ call_count: 12, total_cputime: 61, total_time: 40 }) });
    expect(parseGraphUsagePct(headers)).toBe(61);
  });

  it("also considers X-Business-Use-Case-Usage and keeps the worst value", () => {
    const headers = new Headers({
      "x-app-usage": JSON.stringify({ call_count: 10, total_cputime: 5, total_time: 5 }),
      "x-business-use-case-usage": JSON.stringify({
        "123": [{ type: "instagram", call_count: 72, total_cputime: 3, total_time: 4 }],
      }),
    });
    expect(parseGraphUsagePct(headers)).toBe(72);
  });

  it("returns null when no usage header is present or it is malformed", () => {
    expect(parseGraphUsagePct(new Headers())).toBeNull();
    expect(parseGraphUsagePct(new Headers({ "x-app-usage": "not json" }))).toBeNull();
    expect(parseGraphUsagePct(new Headers({ "x-app-usage": JSON.stringify({ call_count: "x" }) }))).toBeNull();
  });
});

describe("igGraphUsagePct", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tracks the usage reported by the latest Business Discovery response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(graphResponse({ "x-app-usage": JSON.stringify({ call_count: 35 }) })));
    await businessDiscovery("salon", config);
    expect(igGraphUsagePct()).toBe(35);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(graphResponse(
      { "x-app-usage": JSON.stringify({ call_count: 64 }) },
      { error: { message: "Invalid user id", code: 110 } },
    )));
    await businessDiscovery("unknown", config);
    expect(igGraphUsagePct()).toBe(64);
  });
});

describe("quotaGuardThresholdPct", () => {
  it("defaults to 60 and accepts a valid override", () => {
    expect(quotaGuardThresholdPct(undefined)).toBe(60);
    expect(quotaGuardThresholdPct("45")).toBe(45);
  });

  it("falls back to 60 for out-of-range or junk values", () => {
    expect(quotaGuardThresholdPct("0")).toBe(60);
    expect(quotaGuardThresholdPct("150")).toBe(60);
    expect(quotaGuardThresholdPct("abc")).toBe(60);
  });
});
