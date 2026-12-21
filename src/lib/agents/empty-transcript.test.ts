import { describe, expect, it } from "vitest";
import { EMPTY_TRANSCRIPT_GRACE_MS, isEmptyTranscriptFinal } from "./empty-transcript";

describe("isEmptyTranscriptFinal", () => {
  const now = new Date("2026-12-21T12:00:00Z");

  it("keeps retrying a recent call (transcript may still arrive)", () => {
    expect(isEmptyTranscriptFinal(new Date(now.getTime() - 5 * 60 * 1000), now)).toBe(false);
  });

  it("gives up once the call is older than the grace period", () => {
    expect(isEmptyTranscriptFinal(new Date(now.getTime() - EMPTY_TRANSCRIPT_GRACE_MS - 1), now)).toBe(true);
  });

  it("uses a one-hour grace period", () => {
    expect(EMPTY_TRANSCRIPT_GRACE_MS).toBe(60 * 60 * 1000);
  });
});
