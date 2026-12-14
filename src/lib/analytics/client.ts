import { parseTrackStats, type TrackStats } from "./schema";

export type TrackStatsResult =
  | { status: "ok"; stats: TrackStats }
  | { status: "unavailable"; reason: string };

/** Server-side only: reads ANALYTICS_BASE_URL + INTERNAL_API_TOKEN. Never import from a client component. */
export async function fetchTrackStats(from: string, to: string, fetchImpl: typeof fetch = fetch): Promise<TrackStatsResult> {
  const base = process.env.ANALYTICS_BASE_URL;
  const token = process.env.INTERNAL_API_TOKEN;
  if (!base || !token) return { status: "unavailable", reason: "not_configured" };
  try {
    const url = `${base.replace(/\/+$/, "")}/api/internal/track/stats?from=${from}&to=${to}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { status: "unavailable", reason: `http_${res.status}` };
    const stats = parseTrackStats(await res.json());
    return stats ? { status: "ok", stats } : { status: "unavailable", reason: "invalid_response" };
  } catch {
    return { status: "unavailable", reason: "network" };
  }
}
