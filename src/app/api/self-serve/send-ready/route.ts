/**
 * Sends the "account ready" magic link via BOTH email and smsmode SMS for
 * self-serve `/pro/creer-ma-page` signups that started without a booking URL
 * to scrape.
 *
 * Auth mirrors /api/self-serve/onboard: constant-time Bearer check against
 * `SELF_SERVE_ONBOARD_SECRET`.
 */

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isBearerAuthorized } from "@/lib/bearer-auth";
import { prisma } from "@/lib/db";
import { maybeSendReadyNotifications } from "@/lib/onboarding/magic-link";
import { reserveSalonSlug } from "@/lib/onboarding/self-serve-salon";
import { slugify } from "@/lib/slugs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  targetUid: z.string().min(1),
  email: z.string().email(),
  phone: z.string().trim().optional(),
  salonName: z.string().trim().min(1),
  publicBaseUrl: z.enum(["https://glaura.ai", "https://staging-1.glaura.ai"]).optional(),
});

export async function POST(req: NextRequest) {
  if (!isBearerAuthorized(req.headers.get("authorization"), process.env.SELF_SERVE_ONBOARD_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_body", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { targetUid, email, phone, salonName } = parsed.data;
  const externalRef = `self_serve:${targetUid}`;

  let salonId: string | null = null;
  try {
    const existing = await prisma.salon.findFirst({ where: { externalRef }, select: { id: true } });
    if (existing) {
      await prisma.salon.update({
        where: { id: existing.id },
        data: {
          name: salonName,
          contactEmail: email,
          ...(phone ? { phone } : {}),
          accountStatusLabel: "self_serve_onboarding",
        },
      });
      salonId = existing.id;
    } else {
      const created = await prisma.salon.create({
        data: {
          name: salonName,
          slug: await reserveSalonSlug(prisma, slugify(salonName)),
          contactEmail: email,
          phone: phone ?? null,
          source: "IMPORT",
          externalRef,
          status: "INTERESSE",
          accountStatusLabel: "self_serve_onboarding",
        },
        select: { id: true },
      });
      salonId = created.id;
    }
  } catch (error) {
    console.error("self_serve_send_ready_crm_upsert_failed", { targetUid, error });
  }

  const result = await maybeSendReadyNotifications({
    uid: targetUid,
    email,
    phone,
    salonName,
  });

  if (!result.emailSent && !result.smsSent) {
    return NextResponse.json(
      { ok: false, salonId, emailSent: false, smsSent: false, error: result.emailError ?? result.smsError ?? "send_failed" },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    salonId,
    emailSent: result.emailSent,
    smsSent: result.smsSent,
  });
}
