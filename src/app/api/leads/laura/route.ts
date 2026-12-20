/**
 * Inbound Laura lead API.
 *
 * A service-to-service endpoint the marketing site calls when a salon submits
 * the "être rappelée" form on /laura. It lands the lead directly in the CRM
 * pipeline so a commercial can work it, instead of it sitting in Airtable until
 * someone remembers to run `scripts/import-airtable.ts`.
 *
 * This is deliberately NOT /api/self-serve/onboard: that endpoint provisions an
 * account and enqueues a scrape job. A callback request is a lead, not a signup
 * — the salon has asked to be called, nothing more, and its booking URL is
 * optional.
 *
 * Auth is a shared secret (`LAURA_LEAD_SECRET`) presented as
 * `Authorization: Bearer <secret>` and compared in constant time, mirroring the
 * self-serve endpoint.
 */

import { NextResponse, after, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/slugs";
import {
  detectBookingTool,
  externalRefFor,
  isBearerAuthorized,
  lauraLeadSchema,
  notesFor,
  salonNameFor,
  sourceLabelFor,
} from "@/lib/leads/laura-lead";
import { classifyAcquisition, mergeFirstTouchAttribution } from "@/lib/leads/attribution";
import { provisionLauraAccount } from "@/lib/leads/laura-provision";
import { assignInboundRoundRobin } from "@/lib/pipeline/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reserves the first free Salon slug starting at `base`, then `base-1`, … */
async function reserveSalonSlug(base: string): Promise<string> {
  const root = base || "salon";
  for (let i = 0; i < 500; i++) {
    const candidate = i === 0 ? root : `${root}-${i}`;
    const existing = await prisma.salon.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!existing) return candidate;
  }
  throw new Error(`Could not reserve a free Salon slug for base "${base}"`);
}

export async function POST(req: NextRequest) {
  if (!isBearerAuthorized(req.headers.get("authorization"), process.env.LAURA_LEAD_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = lauraLeadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

  const externalRef = externalRefFor(body);
  const salonName = salonNameFor(body);
  const notes = notesFor(body);

  const existing = await prisma.salon.findFirst({
    where: { externalRef },
    select: {
      id: true,
      acquisitionChannel: true,
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
      adClickId: true,
      referrer: true,
    },
  });
  const attributionPatch = mergeFirstTouchAttribution(existing, classifyAcquisition(body));

  const shared = {
    name: salonName,
    contactName: body.name ?? undefined,
    contactEmail: body.email ?? undefined,
    phone: body.phone ?? undefined,
    instagram: body.instagram ?? undefined,
    bookingUrl: body.bookingLink ?? undefined,
    bookingTool: detectBookingTool(body.bookingLink),
    // The salon raised its hand; it is warmer than anything we found ourselves.
    status: "INTERESSE" as const,
    leadTemperature: "CHAUD",
    sourceLabel: sourceLabelFor(body),
    notes,
    lastContactedAt: null,
    // Every submission (new or repeat) restarts VIGIE's call-back SLA clock.
    lastInboundLeadAt: new Date(),
    ...attributionPatch,
  };

  const salon = existing
    ? await prisma.salon.update({ where: { id: existing.id }, data: shared })
    : await prisma.salon.create({
        data: {
          ...shared,
          slug: await reserveSalonSlug(slugify(salonName)),
          source: "MANUAL",
          externalRef,
          // Someone has to ring them back — surface it on today's list.
          nextActionAt: new Date(),
        },
      });

  // Inbound "Être appelé" leads are Priority A and assigned in round-robin to active commercials.
  if (!existing && !salon.assignedToId) {
    try {
      const assignedRepId = await assignInboundRoundRobin(salon.id);
      if (assignedRepId) {
        await prisma.salesTask.create({
          data: {
            title: "Appeler sous 48 h — lead entrant",
            context: notes,
            assignedToId: assignedRepId,
            salonId: salon.id,
            dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
          },
        });
      }
    } catch (err) {
      console.error("laura_lead_round_robin_failed", { salonId: salon.id, error: err });
    }
  }

  // Only a salon that typed the SMS code gets an account and an access email.
  // The lead above is recorded either way, so an unverified submission is still
  // a callback a commercial can work — it just cannot mint an account for
  // someone else's salon or mail an address its author does not own. The site
  // calls this endpoint twice: once on submit, once after the code checks out.
  if (!body.phoneVerified || !body.phone) {
    return NextResponse.json({
      ok: true,
      salonId: salon.id,
      created: !existing,
      account: "pending_verification",
      accessEmailSent: false,
    });
  }

  // Deliberately after the CRM write and deliberately non-fatal: the lead is
  // already captured in Airtable and here, so a bad minute in Firebase must not
  // lose it. The salon gets a callback either way, and a commercial can trigger
  // access by hand.
  const account = await provisionLauraAccount({
    bookingUrl: body.bookingLink,
    contactName: body.name ?? salonName,
    email: body.email ?? "",
    instagram: body.instagram,
    phone: body.phone,
    salonName,
  });

  if (account.status === "failed") {
    console.error("laura_lead_account_failed", { externalRef, error: account.error });
  }

  if (account.status === "created" || account.status === "existing") {
    // Link Salon.providerId immediately so Stripe Checkout offer links & billing sync work out of the box.
    await prisma.salon
      .updateMany({ where: { id: salon.id, providerId: null }, data: { providerId: account.uid } })
      .catch((error: unknown) => console.error("laura_lead_provider_link_failed", { salonId: salon.id, error }));

    // After the response, not before it. The salon is watching a spinner and
    // the account already exists — making them wait on an SMTP handshake buys
    // nothing. `after` keeps the invocation alive until the send finishes.
    const send = account.sendAccessEmail;
    after(async () => {
      const mail = await send().catch((error: unknown) => ({
        error: error instanceof Error ? error.message : String(error),
        sent: false,
      }));
      if (!mail.sent) {
        console.error("laura_lead_access_email_failed", { externalRef, error: mail.error });
      }
    });
  }

  return NextResponse.json({
    ok: true,
    salonId: salon.id,
    created: !existing,
    account: account.status,
    // The send is scheduled, not finished — reporting it as sent would be a
    // guess, and nothing downstream reads this field to decide anything.
    accessEmailQueued: account.status === "created" || account.status === "existing",
  });
}
