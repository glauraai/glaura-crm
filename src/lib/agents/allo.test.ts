import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearAlloTranscriptCache,
  fetchAlloTranscript,
  formatAlloTranscript,
  parseAlloDurationSeconds,
  parseAlloWebhook,
  verifyAlloSignature,
} from "./allo";

describe("verifyAlloSignature (Standard Webhooks / WithAllo)", () => {
  it("verifies Standard Webhooks whsec_<base64> signatures with v1, prefix and rotation list", () => {
    const rawKey = Buffer.from("0123456789abcdef01234567", "utf8");
    const secret = `whsec_${rawKey.toString("base64")}`;
    const webhookId = "msg_2NfDKEm9sF8xK3pQr1Zt";
    const timestamp = "1795907400";
    const rawBody = JSON.stringify({ topic: "call.completed", data: { id: "cll_1" } });

    const validSig = createHmac("sha256", rawKey)
      .update(`${webhookId}.${timestamp}.${rawBody}`)
      .digest("base64");

    expect(
      verifyAlloSignature({
        rawBody,
        signature: `v1,invalidSig== v1,${validSig}`,
        timestamp,
        webhookId,
        secret,
        nowMs: Number(timestamp) * 1000 + 30_000,
      }),
    ).toBe(true);

    // Rejects tampered payload
    expect(
      verifyAlloSignature({
        rawBody: rawBody + " ",
        signature: `v1,${validSig}`,
        timestamp,
        webhookId,
        secret,
        nowMs: Number(timestamp) * 1000 + 30_000,
      }),
    ).toBe(false);

    // Rejects stale replay (> 5 min)
    expect(
      verifyAlloSignature({
        rawBody,
        signature: `v1,${validSig}`,
        timestamp,
        webhookId,
        secret,
        nowMs: Number(timestamp) * 1000 + 400_000,
      }),
    ).toBe(false);
  });

  it("still accepts raw non-whsec secrets for backwards compatibility", () => {
    const secret = "plain_test_secret";
    const webhookId = "msg_1";
    const timestamp = "1795907400";
    const rawBody = "{}";
    const sig = createHmac("sha256", secret).update(`${webhookId}.${timestamp}.${rawBody}`).digest("base64");

    expect(
      verifyAlloSignature({
        rawBody,
        signature: `v1,${sig}`,
        timestamp,
        webhookId,
        secret,
        nowMs: Number(timestamp) * 1000,
      }),
    ).toBe(true);
  });
});

describe("parseAlloWebhook & duration", () => {
  it("parses call.completed payload and duration string", () => {
    expect(parseAlloDurationSeconds("6m 12s")).toBe(372);
    const parsed = parseAlloWebhook({
      topic: "call.completed",
      timestamp: "2026-11-28T23:00:00.000Z",
      data: {
        id: "cll_abc",
        type: "OUTBOUND",
        from_number: "+33189000000",
        to: "+33612345678",
        length: "3m 10s",
        result: "ANSWERED",
        summary: "Salon intéressé par Laura IA",
        recording_url: "https://storage.withallo.com/rec.mp3",
      },
    });
    expect(parsed).toMatchObject({
      topic: "call.completed",
      externalId: "cll_abc",
      callDirection: "OUTBOUND",
      prospectPhone: "+33612345678",
      durationSec: 190,
      summary: "Salon intéressé par Laura IA",
    });
  });
});

describe("formatAlloTranscript", () => {
  it("labels rep (USER) and salon (EXTERNAL) turns, one per line", () => {
    expect(
      formatAlloTranscript([
        { source: "USER", text: "Bonjour, je suis Simone." },
        { source: "EXTERNAL", text: " Allô, oui " },
        { source: "EXTERNAL", text: "" },
      ]),
    ).toBe("Rep: Bonjour, je suis Simone.\nSalon: Allô, oui");
  });

  it("returns null for empty or non-array input", () => {
    expect(formatAlloTranscript([])).toBeNull();
    expect(formatAlloTranscript(undefined)).toBeNull();
    expect(formatAlloTranscript("x")).toBeNull();
  });
});

describe("fetchAlloTranscript", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    clearAlloTranscriptCache();
  });

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  it("returns null without ALLO_API_KEY", async () => {
    vi.stubEnv("ALLO_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchAlloTranscript("cll-1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves the Allo number, pages v1 calls and formats the matching transcript", async () => {
    vi.stubEnv("ALLO_API_KEY", "k");
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/v2/api/conversations/items/cll-2")) return json({ data: { id: "cll-2", allo_number: "+33745809972" } });
      if (url.includes("page=0")) {
        return json({ data: { results: [{ id: "cll-9", transcript: [] }], metadata: { pagination: { has_next_page: true } } } });
      }
      if (url.includes("page=1")) {
        return json({
          data: {
            results: [{ id: "cll-2", transcript: [{ source: "USER", text: "Allô" }] }],
            metadata: { pagination: { has_next_page: false } },
          },
        });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchAlloTranscript("cll-2")).toBe("Rep: Allô");
    const v1Url = String(fetchMock.mock.calls[1][0]);
    expect(v1Url).toContain("/v1/api/calls?");
    expect(v1Url).toContain("allo_number=%2B33745809972");
    expect((fetchMock.mock.calls[1] as unknown[])[1]).toMatchObject({ headers: { Authorization: "Api-Key k" } });
  });

  it("returns null when the call is not found or the API fails", async () => {
    vi.stubEnv("ALLO_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    expect(await fetchAlloTranscript("cll-3")).toBeNull();
  });

  it("never calls the API for non-call ids (SMS msg-…)", async () => {
    vi.stubEnv("ALLO_API_KEY", "k");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchAlloTranscript("msg-1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("caches results, including misses, so retries do not hit the API again", async () => {
    vi.stubEnv("ALLO_API_KEY", "k");
    const fetchMock = vi.fn(async () => json({}, 429));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchAlloTranscript("cll-4")).toBeNull();
    expect(await fetchAlloTranscript("cll-4")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
