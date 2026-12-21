import { INSTAGRAM_ONLY_HOME, isInstagramOnly, isPathAllowedForInstagramOnly } from "@/lib/roles";

export type GuardDecision = { kind: "allow" } | { kind: "redirect"; to: string } | { kind: "forbid" };

const SAFE_METHODS = new Set(["GET", "HEAD"]);

/** Where an Instagram-only session may go: its section, sign-in/out, and nothing else. */
export function instagramOnlyGuard(role: string | null | undefined, method: string, pathname: string): GuardDecision {
  if (!isInstagramOnly({ role })) return { kind: "allow" };
  if (isPathAllowedForInstagramOnly(pathname) || pathname === "/login" || pathname.startsWith("/api/auth/")) return { kind: "allow" };
  return SAFE_METHODS.has(method.toUpperCase()) && !pathname.startsWith("/api/") ? { kind: "redirect", to: INSTAGRAM_ONLY_HOME } : { kind: "forbid" };
}
