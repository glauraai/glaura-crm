import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { VIEW_AS_COOKIE, VIEW_AS_TTL_SECONDS, canImpersonate, getViewAsSecret, signViewAs } from "@/lib/impersonation";

const bodySchema = z.object({ userId: z.string().min(1).max(100) });

export async function POST(request: Request) {
  const secret = getViewAsSecret();
  if (!secret) return NextResponse.json({ error: "view_as_disabled" }, { status: 503 });
  const jar = await cookies();
  if (jar.has(VIEW_AS_COOKIE)) return NextResponse.json({ error: "already_viewing_as" }, { status: 409 });

  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const admin = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true } });
  if (!admin || admin.role !== "ADMIN") return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, role: true, active: true } });
  if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!canImpersonate(admin, target)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const log = await prisma.impersonationLog.create({ data: { adminId: admin.id, targetId: target.id } });
  const expiresAt = Date.now() + VIEW_AS_TTL_SECONDS * 1000;
  jar.set(VIEW_AS_COOKIE, signViewAs({ targetId: target.id, logId: log.id, expiresAt }, secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: VIEW_AS_TTL_SECONDS,
  });
  console.info("view_as_start", { adminId: admin.id, targetId: target.id, logId: log.id });
  return NextResponse.json({ ok: true });
}
