import { NextResponse, type NextRequest } from "next/server";
import { VIEW_AS_COOKIE, isBlockedWrite } from "@/lib/impersonation";

// "Voir en tant que" is read-only: any write while the view-as cookie is present is refused
// (server actions are POSTs, so they are covered). Cookie presence is enough, the HMAC is not checked here.
export function proxy(request: NextRequest) {
  const hasCookie = request.cookies.has(VIEW_AS_COOKIE);
  if (isBlockedWrite(request.method, request.nextUrl.pathname, hasCookie)) {
    return NextResponse.json({ error: "view_as_read_only" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
