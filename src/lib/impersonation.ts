import { createHmac, timingSafeEqual } from "node:crypto";

export const VIEW_AS_COOKIE = "glaura_view_as";
export const VIEW_AS_TTL_SECONDS = 3600;

export type ViewAsPayload = { targetId: string; logId: string; expiresAt: number };

export function getViewAsSecret(): string | null {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || null;
}

const mac = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function signViewAs({ targetId, logId, expiresAt }: ViewAsPayload, secret: string): string {
  const data = `${targetId}.${logId}.${expiresAt}`;
  return `${data}.${mac(data, secret)}`;
}

/** Returns the payload when the signature is valid and (unless ignoreExpiry) not expired. */
export function verifyViewAs(value: string | undefined | null, secret: string, now = Date.now(), ignoreExpiry = false): ViewAsPayload | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [targetId, logId, exp, sig] = parts;
  if (!targetId || !logId || !/^\d+$/.test(exp) || !sig) return null;
  const expected = Buffer.from(mac(`${targetId}.${logId}.${exp}`, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const expiresAt = Number(exp);
  if (!ignoreExpiry && expiresAt <= now) return null;
  return { targetId, logId, expiresAt };
}

export function canImpersonate(
  admin: { id: string; role?: string | null },
  target: { id: string; role?: string | null; active: boolean },
): boolean {
  return admin.role === "ADMIN" && target.active && target.role !== "ADMIN" && target.id !== admin.id;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isBlockedWrite(method: string, pathname: string, hasCookie: boolean): boolean {
  if (!hasCookie || SAFE_METHODS.has(method.toUpperCase())) return false;
  // NextAuth's own routes (sign-in/out) stay usable; they never write CRM data.
  if (pathname.startsWith("/api/auth/")) return false;
  return !(method.toUpperCase() === "POST" && pathname === "/api/impersonation/stop");
}
