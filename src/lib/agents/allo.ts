import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_TIMESTAMP_DRIFT_SEC = 300; // 5-minute replay window

export function verifyAlloSignature(input: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  webhookId: string | null;
  secret: string;
  nowMs?: number;
}): boolean {
  const { rawBody, signature, timestamp, webhookId, secret, nowMs = Date.now() } = input;
  if (!signature || !timestamp || !secret.trim()) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - tsNum) > MAX_TIMESTAMP_DRIFT_SEC) return false;

  const signedContent = webhookId ? `${webhookId}.${timestamp}.${rawBody}` : `${timestamp}.${rawBody}`;
  // Standard Webhooks (Svix / WithAllo): secrets prefixed with `whsec_` are
  // base64-encoded raw HMAC keys; strip the prefix and decode to bytes.
  const trimmedSecret = secret.trim();
  const keyMaterial: Buffer | string = trimmedSecret.startsWith("whsec_")
    ? Buffer.from(trimmedSecret.slice("whsec_".length), "base64")
    : trimmedSecret;

  const expectedB64 = createHmac("sha256", keyMaterial).update(signedContent).digest("base64");
  const expectedHex = createHmac("sha256", keyMaterial).update(signedContent).digest("hex");

  const candidates = signature
    .split(/\s+/)
    .flatMap((part) => (part.includes(",") ? [part.split(",").slice(1).join(",")] : [part]))
    .map((part) => part.replace(/^sha256=/i, "").trim())
    .filter(Boolean);

  for (const cand of candidates) {
    for (const expected of [expectedB64, expectedHex]) {
      const a = Buffer.from(cand);
      const b = Buffer.from(expected);
      if (a.length === b.length && timingSafeEqual(a, b)) return true;
    }
  }
  return false;
}

export function parseAlloDurationSeconds(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.round(value);
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);

  let total = 0;
  let matched = false;
  const h = trimmed.match(/(\d+)\s*h/i);
  const m = trimmed.match(/(\d+)\s*m/i);
  const s = trimmed.match(/(\d+)\s*s/i);
  if (h) { total += Number(h[1]) * 3600; matched = true; }
  if (m) { total += Number(m[1]) * 60; matched = true; }
  if (s) { total += Number(s[1]); matched = true; }
  return matched ? total : null;
}

export type ParsedAlloEvent = {
  topic: string;
  externalId: string;
  occurredAt: Date;
  callDirection: "INBOUND" | "OUTBOUND" | null;
  callResult: string | null;
  fromNumber: string | null;
  toNumber: string | null;
  prospectPhone: string | null;
  durationSec: number | null;
  summary: string | null;
  rawTranscript: string | null;
  recordingUrl: string | null;
};

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export function parseAlloWebhook(payload: unknown): ParsedAlloEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const topic = strOrNull(root.topic);
  const data = root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : null;
  if (!topic || !data) return null;

  const externalId = strOrNull(data.id);
  if (!externalId) return null;

  const rawType = strOrNull(data.type)?.toUpperCase();
  const callDirection = rawType === "INBOUND" || rawType === "OUTBOUND" ? rawType : null;
  const fromNumber = strOrNull(data.from_number) ?? strOrNull(data.from);
  const toNumber = strOrNull(data.to) ?? strOrNull(data.to_number);
  const prospectPhone = callDirection === "INBOUND" ? fromNumber : callDirection === "OUTBOUND" ? toNumber : (fromNumber ?? toNumber);

  const dateStr = strOrNull(data.start_date) ?? strOrNull(root.timestamp);
  const parsedDate = dateStr ? new Date(dateStr) : new Date();
  const occurredAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  let rawTranscript: string | null = null;
  if (typeof data.transcript === "string" && data.transcript.trim()) {
    rawTranscript = data.transcript.trim();
  } else if (Array.isArray(data.transcript)) {
    rawTranscript = data.transcript
      .map((entry) => {
        if (typeof entry === "string") return entry;
        if (entry && typeof entry === "object") {
          const e = entry as Record<string, unknown>;
          const speaker = strOrNull(e.speaker) ?? strOrNull(e.role) ?? "";
          const text = strOrNull(e.text) ?? strOrNull(e.content) ?? "";
          return speaker ? `${speaker}: ${text}` : text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n") || null;
  }

  return {
    topic,
    externalId,
    occurredAt,
    callDirection,
    callResult: strOrNull(data.result)?.toUpperCase() ?? null,
    fromNumber,
    toNumber,
    prospectPhone,
    durationSec: parseAlloDurationSeconds(data.length ?? data.duration),
    summary: strOrNull(data.summary) ?? strOrNull(data.body),
    rawTranscript,
    recordingUrl: strOrNull(data.recording_url),
  };
}

const ALLO_SPEAKER_LABELS: Record<string, string> = { USER: "Rep", EXTERNAL: "Salon" };
const ALLO_CALLS_PAGE_SIZE = 50;
const ALLO_MAX_PAGES = 10;
// The agents-worker re-polls unfinished transcripts every 20s; cache each lookup
// (hits and misses) so a stuck row costs at most one Allo lookup per TTL (HTTP 429 otherwise).
const ALLO_TRANSCRIPT_CACHE_TTL_MS = 10 * 60 * 1000;
const alloTranscriptCache = new Map<string, { at: number; value: string | null }>();

export function clearAlloTranscriptCache(): void {
  alloTranscriptCache.clear();
}

/** Formats Allo v1 `transcript` turns ({ source, text }) as "Rep: …" / "Salon: …" lines. */
export function formatAlloTranscript(turns: unknown): string | null {
  if (!Array.isArray(turns)) return null;
  const lines = turns
    .map((turn) => {
      if (!turn || typeof turn !== "object") return null;
      const t = turn as Record<string, unknown>;
      const text = strOrNull(t.text);
      if (!text) return null;
      const source = strOrNull(t.source)?.toUpperCase() ?? "";
      return `${ALLO_SPEAKER_LABELS[source] ?? (source || "?")}: ${text}`;
    })
    .filter((line): line is string => Boolean(line));
  return lines.length ? lines.join("\n") : null;
}

/**
 * Fetches a call transcript. Only `GET /v1/api/calls` returns transcripts and it
 * cannot filter by id, so: resolve the call's Allo number via the v2 item, then
 * page newest-first until the call id shows up.
 */
export async function fetchAlloTranscript(callId: string): Promise<string | null> {
  const apiKey = process.env.ALLO_API_KEY?.trim();
  if (!apiKey || !callId.startsWith("cll-")) return null; // only calls have transcripts (not SMS msg-…)
  const cached = alloTranscriptCache.get(callId);
  if (cached && Date.now() - cached.at < ALLO_TRANSCRIPT_CACHE_TTL_MS) return cached.value;
  const value = await lookupAlloTranscript(callId, apiKey);
  alloTranscriptCache.set(callId, { at: Date.now(), value });
  return value;
}

async function lookupAlloTranscript(callId: string, apiKey: string): Promise<string | null> {
  const base = (process.env.ALLO_API_BASE_URL?.trim() || "https://api.withallo.com").replace(/\/+$/, "");
  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`, {
      headers: { Authorization: `Api-Key ${apiKey}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`Allo ${path.split("?")[0]} -> HTTP ${res.status}`);
    return (await res.json()) as { data?: Record<string, unknown> };
  };
  try {
    const item = await get(`/v2/api/conversations/items/${encodeURIComponent(callId)}`);
    const alloNumber = strOrNull(item.data?.allo_number);
    if (!alloNumber) return null;
    for (let page = 0; page < ALLO_MAX_PAGES; page++) {
      const qs = new URLSearchParams({ allo_number: alloNumber, size: String(ALLO_CALLS_PAGE_SIZE), page: String(page) });
      const { data } = await get(`/v1/api/calls?${qs}`);
      const results = Array.isArray(data?.results) ? (data.results as Array<Record<string, unknown>>) : [];
      const call = results.find((c) => c.id === callId);
      if (call) return formatAlloTranscript(call.transcript);
      const pagination = (data?.metadata as { pagination?: { has_next_page?: boolean } } | undefined)?.pagination;
      if (!pagination?.has_next_page) return null;
    }
    return null;
  } catch (err) {
    console.warn(`[allo] transcript fetch failed for ${callId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}
