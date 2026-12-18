import { describe, expect, it } from "vitest";
import { issueState, verifyState, STATE_TTL_MS } from "./connect-state";

const now = new Date("2026-12-18T10:00:00Z");
describe("OAuth state bound to the user", () => {
  it("accepts the state issued to the same user within 10 minutes", () => {
    const { state, cookie } = issueState("u1", now);
    expect(verifyState({ param: state, cookie, userId: "u1", now: new Date(now.getTime() + 60_000) })).toBe(true);
  });
  it("rejects a mismatching state parameter", () => {
    const { cookie } = issueState("u1", now);
    expect(verifyState({ param: "forged", cookie, userId: "u1", now })).toBe(false);
    expect(verifyState({ param: null, cookie, userId: "u1", now })).toBe(false);
  });
  it("rejects an expired state", () => {
    const { state, cookie } = issueState("u1", now);
    expect(verifyState({ param: state, cookie, userId: "u1", now: new Date(now.getTime() + STATE_TTL_MS + 1) })).toBe(false);
  });
  it("rejects a state issued to another user or a missing cookie", () => {
    const { state, cookie } = issueState("u1", now);
    expect(verifyState({ param: state, cookie, userId: "u2", now })).toBe(false);
    expect(verifyState({ param: state, cookie: undefined, userId: "u1", now })).toBe(false);
    expect(verifyState({ param: state, cookie: "garbage", userId: "u1", now })).toBe(false);
  });
});
