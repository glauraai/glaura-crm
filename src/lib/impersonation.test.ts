import { describe, expect, it } from "vitest";
import { canImpersonate, isBlockedWrite, signViewAs, verifyViewAs } from "./impersonation";

const SECRET = "test-secret";
const now = 1_700_000_000_000;

describe("signViewAs / verifyViewAs", () => {
  it("round-trips a valid cookie", () => {
    const v = signViewAs({ targetId: "t1", logId: "l1", expiresAt: now + 1000 }, SECRET);
    expect(verifyViewAs(v, SECRET, now)).toEqual({ targetId: "t1", logId: "l1", expiresAt: now + 1000 });
  });
  it("rejects a tampered payload", () => {
    const v = signViewAs({ targetId: "t1", logId: "l1", expiresAt: now + 1000 }, SECRET);
    expect(verifyViewAs(v.replace("t1", "t2"), SECRET, now)).toBeNull();
  });
  it("rejects a tampered signature", () => {
    const v = signViewAs({ targetId: "t1", logId: "l1", expiresAt: now + 1000 }, SECRET);
    expect(verifyViewAs(v.slice(0, -2) + "xx", SECRET, now)).toBeNull();
  });
  it("rejects expired cookies", () => {
    const v = signViewAs({ targetId: "t1", logId: "l1", expiresAt: now - 1 }, SECRET);
    expect(verifyViewAs(v, SECRET, now)).toBeNull();
  });
  it("rejects malformed values", () => {
    for (const v of ["", "a.b.c", "a.b.nan.sig", "a.b.1.c.d", undefined]) expect(verifyViewAs(v, SECRET, now)).toBeNull();
  });
  it("rejects a wrong secret", () => {
    const v = signViewAs({ targetId: "t1", logId: "l1", expiresAt: now + 1000 }, SECRET);
    expect(verifyViewAs(v, "other", now)).toBeNull();
  });
});

describe("canImpersonate", () => {
  const admin = { id: "a", role: "ADMIN" };
  const rep = { id: "r", role: "COMMERCIAL", active: true };
  it("allows an admin to view an active non-admin", () => expect(canImpersonate(admin, rep)).toBe(true));
  it("denies non-admin actors", () => {
    expect(canImpersonate({ id: "m", role: "MANAGER" }, rep)).toBe(false);
    expect(canImpersonate({ id: "c", role: "COMMERCIAL" }, rep)).toBe(false);
  });
  it("denies admin targets, self and inactive targets", () => {
    expect(canImpersonate(admin, { id: "b", role: "ADMIN", active: true })).toBe(false);
    expect(canImpersonate(admin, { id: "a", role: "COMMERCIAL", active: true })).toBe(false);
    expect(canImpersonate(admin, { ...rep, active: false })).toBe(false);
  });
});

describe("isBlockedWrite", () => {
  it("never blocks without the cookie", () => expect(isBlockedWrite("POST", "/x", false)).toBe(false));
  it("allows safe methods", () => {
    for (const m of ["GET", "HEAD", "OPTIONS"]) expect(isBlockedWrite(m, "/x", true)).toBe(false);
  });
  it("blocks writes with the cookie", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(isBlockedWrite(m, "/api/x", true)).toBe(true);
  });
  it("allows only POST /api/impersonation/stop", () => {
    expect(isBlockedWrite("POST", "/api/impersonation/stop", true)).toBe(false);
    expect(isBlockedWrite("POST", "/api/impersonation/start", true)).toBe(true);
  });
  it("lets NextAuth sign-in/sign-out through so a stale cookie never locks anyone out", () => {
    expect(isBlockedWrite("POST", "/api/auth/signout", true)).toBe(false);
    expect(isBlockedWrite("POST", "/api/auth/callback/google", true)).toBe(false);
  });
});
