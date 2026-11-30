import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { VIEW_AS_COOKIE, getViewAsSecret, verifyViewAs } from "@/lib/impersonation";

export async function POST() {
  const jar = await cookies();
  const secret = getViewAsSecret();
  // Expired cookies are still honoured here so the audit log is closed.
  const payload = secret ? verifyViewAs(jar.get(VIEW_AS_COOKIE)?.value, secret, Date.now(), true) : null;
  if (payload) {
    await prisma.impersonationLog.updateMany({ where: { id: payload.logId, endedAt: null }, data: { endedAt: new Date() } });
    console.info("view_as_stop", { targetId: payload.targetId, logId: payload.logId });
  }
  jar.delete(VIEW_AS_COOKIE);
  return NextResponse.json({ ok: true });
}
