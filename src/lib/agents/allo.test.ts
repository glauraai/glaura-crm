import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseAlloDurationSeconds, parseAlloWebhook, verifyAlloSignature } from "./allo";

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
