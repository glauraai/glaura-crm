import { randomBytes, timingSafeEqual } from "node:crypto";

export const STATE_COOKIE = "ig_connect_state";
export const STATE_TTL_MS = 10 * 60 * 1000;

// Cookie value: "<nonce>.<userId>.<issuedAtMs>" — the nonce is also sent to Meta as `state`.
export function issueState(userId: string, now = new Date()) {
  const state = randomBytes(24).toString("base64url");
  return { state, cookie: `${state}.${userId}.${now.getTime()}` };
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function verifyState(input: { param: string | null | undefined; cookie: string | undefined; userId: string; now?: Date }) {
  const { param, cookie, userId, now = new Date() } = input;
  if (!param || !cookie) return false;
  const [nonce, cookieUser, issuedAt, ...rest] = cookie.split(".");
  const age = now.getTime() - Number(issuedAt);
  if (!nonce || !cookieUser || rest.length || !Number.isFinite(age) || age < 0 || age > STATE_TTL_MS) return false;
  return same(nonce, param) && same(cookieUser, userId);
}
