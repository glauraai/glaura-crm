import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { handleInstagramCallback, redirectUri } from "@/lib/instagram-inbox/connect";
import { STATE_COOKIE } from "@/lib/instagram-inbox/connect-state";

// Reached from Meta at /instagram/callback. Outside the (app) group, so it authenticates itself.
export async function GET(request: NextRequest) {
  // Build redirects from the public origin: behind the reverse proxy request.url is the internal host.
  const to = (path: string) => NextResponse.redirect(new URL(path, redirectUri()));
  const session = await auth();
  if (!session?.user?.id) return to("/login");
  if (session.impersonator) return to("/dashboard"); // "voir en tant que" is read-only
  const { redirectTo } = await handleInstagramCallback({
    userId: session.user.id, params: request.nextUrl.searchParams, cookie: request.cookies.get(STATE_COOKIE)?.value,
  });
  const response = to(redirectTo);
  response.cookies.delete(STATE_COOKIE); // single use
  return response;
}
