import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { VIEW_AS_COOKIE, isBlockedWrite } from "@/lib/impersonation";
import { instagramOnlyGuard } from "@/lib/instagram-only-guard";

const SECURE_SESSION_COOKIE = "__Secure-authjs.session-token";

/** Role carried in the session JWT (no DB hit). Null when signed out or the cookie can't be read. */
async function sessionRole(request: NextRequest): Promise<string | null> {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  try {
    const token = await getToken({ req: request, secret, secureCookie: request.cookies.has(SECURE_SESSION_COOKIE) });
    return typeof token?.role === "string" ? token.role : null;
  } catch (error) {
    console.warn("[proxy] session token unreadable", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // "Voir en tant que" is read-only: any write while the view-as cookie is present is refused
  // (server actions are POSTs, so they are covered). Cookie presence is enough, the HMAC is not checked here.
  const hasCookie = request.cookies.has(VIEW_AS_COOKIE);
  if (isBlockedWrite(request.method, pathname, hasCookie)) {
    return NextResponse.json({ error: "view_as_read_only" }, { status: 403 });
  }

  // The shared Instagram login only reaches the Instagram section (pages, API and server-action POSTs alike).
  const decision = instagramOnlyGuard(await sessionRole(request), request.method, pathname);
  if (decision.kind === "redirect") return NextResponse.redirect(new URL(decision.to, request.url));
  if (decision.kind === "forbid") return NextResponse.json({ error: "instagram_only" }, { status: 403 });
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
