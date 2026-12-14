import { expect, it } from "vitest";
import { statsFixture } from "./fixture";
import { parseTrackStats } from "./schema";
import { fetchTrackStats } from "./client";

it("accepts a valid payload", () => expect(parseTrackStats(statsFixture)).toEqual(statsFixture));
it("rejects unknown surface, bad day, negative counts and missing keys", () => {
  expect(parseTrackStats({ ...statsFixture, funnel: [{ ...statsFixture.funnel[0], surface: "tv" }] })).toBeNull();
  expect(parseTrackStats({ ...statsFixture, funnel: [{ ...statsFixture.funnel[0], day: "14/12" }] })).toBeNull();
  expect(parseTrackStats({ ...statsFixture, app: [{ ...statsFixture.app[0], installs: -1 }] })).toBeNull();
  expect(parseTrackStats({ funnel: [] })).toBeNull();
  expect(parseTrackStats(null)).toBeNull();
});

const env = (v: Record<string, string | undefined>) => { for (const [k, x] of Object.entries(v)) { if (x === undefined) delete process.env[k]; else process.env[k] = x; } };
const res = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

it("client: not configured, http error, invalid body, network error, ok", async () => {
  env({ ANALYTICS_BASE_URL: undefined, INTERNAL_API_TOKEN: undefined });
  expect(await fetchTrackStats("2026-12-01", "2026-12-14", res({}))).toEqual({ status: "unavailable", reason: "not_configured" });
  env({ ANALYTICS_BASE_URL: "https://a.test/", INTERNAL_API_TOKEN: "t" });
  expect(await fetchTrackStats("2026-12-01", "2026-12-14", res({}, 500))).toEqual({ status: "unavailable", reason: "http_500" });
  expect(await fetchTrackStats("2026-12-01", "2026-12-14", res({ nope: 1 }))).toEqual({ status: "unavailable", reason: "invalid_response" });
  expect(await fetchTrackStats("2026-12-01", "2026-12-14", (async () => { throw new Error("x"); }) as unknown as typeof fetch)).toEqual({ status: "unavailable", reason: "network" });
  let seen: { url: string; auth: string | null } | null = null;
  const spy = (async (u: string, init: RequestInit) => { seen = { url: u, auth: new Headers(init.headers).get("authorization") }; return new Response(JSON.stringify(statsFixture)); }) as unknown as typeof fetch;
  expect((await fetchTrackStats("2026-12-01", "2026-12-14", spy)).status).toBe("ok");
  expect(seen).toEqual({ url: "https://a.test/api/internal/track/stats?from=2026-12-01&to=2026-12-14", auth: "Bearer t" });
});
