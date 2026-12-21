"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isInstagramOnly, isManagerOrAdmin, requireManager } from "@/lib/access";
import { prisma } from "@/lib/db";
import { isDailyPriorityActive, startOfDay } from "@/lib/dailyPriority";
import { geocodeAddress } from "@/lib/geocode";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { uniqueEmailTemplateKey, uniqueSalonSlug } from "@/lib/slugs";
import { defaultEmailFrom } from "@/lib/email";
import { decrypt } from "@/lib/crypto";
import { canRevealOnboardingPassword, prepareAccountBlocker } from "@/lib/onboarding-access";
import { storeEmailImage } from "@/lib/email-assets/store";
import { decryptJobPassword, fetchCompanyUserName, findCredentialJob } from "@/lib/onboarding/salon-credentials";
import { renderWelcomeEmail } from "@/lib/onboarding/welcome-email";
import { getAuth as getFirebaseAuth, getDb as getFirestoreDb } from "@/lib/firebase-admin";
import { findLinkedFirebaseAccounts, salonDeleteBlocker } from "@/lib/leads/firebase-guard";
import { isCalendarMeetingType, parseParisDateTimeInput } from "@/lib/calendar-sync";
import { createSalonCalendarEvent, updateSalonCalendarEvent } from "@/lib/google-calendar";
import { ACTIVITY_LABEL } from "@/lib/labels";
import type { ActivityType, BookingTool, Metier, SalonStatus, SalonType } from "@/generated/prisma/enums";

async function currentUser() {
  const s = await auth();
  // The Instagram-only login never acts on CRM data outside the inbox.
  if (!s?.user || isInstagramOnly(s.user)) return null;
  return s.user;
}

async function requireCurrentUser() {
  const user = await currentUser();
  if (!user?.id) throw new Error("Non authentifié");
  return user;
}

async function assertCanAccessSalon(salonId: string) {
  const user = await requireCurrentUser();
  if (isManagerOrAdmin(user)) return user;

  const salon = await prisma.salon.findUnique({ where: { id: salonId }, select: { assignedToId: true } });
  if (!salon || salon.assignedToId !== user.id) throw new Error("Réservé au commercial assigné, au manager ou à un admin");
  return user;
}

const uniqueSlug = uniqueSalonSlug;

const salonSchema = z.object({
  name: z.string().min(1, "Nom requis"),
  metier: z.array(z.string()).default([]),
  type: z.string().optional(),
  arrondissement: z.string().optional(),
  address: z.string().optional(),
  lat: z.string().optional(),
  lng: z.string().optional(),
  phone: z.string().optional(),
  contactName: z.string().optional(),
  contactEmail: z.string().optional(),
  instagram: z.string().optional(),
  bookingTool: z.string().optional(),
  bookingUrl: z.string().optional(),
  status: z.string().optional(),
  notes: z.string().optional(),
});

function optionalString(value: FormDataEntryValue | null): string | undefined {
  const next = value?.toString().trim();
  return next || undefined;
}

function parseOptionalNumber(value?: string): number | null {
  if (!value) return null;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

async function parse(fd: FormData) {
  const d = salonSchema.parse({
    name: fd.get("name"),
    metier: fd.getAll("metier").map(String),
    type: optionalString(fd.get("type")),
    arrondissement: optionalString(fd.get("arrondissement")),
    address: optionalString(fd.get("address")),
    lat: optionalString(fd.get("lat")),
    lng: optionalString(fd.get("lng")),
    phone: optionalString(fd.get("phone")),
    contactName: optionalString(fd.get("contactName")),
    contactEmail: optionalString(fd.get("contactEmail")),
    instagram: normalizeInstagramHandle(fd.get("instagram")?.toString()) ?? undefined,
    bookingTool: optionalString(fd.get("bookingTool")),
    bookingUrl: optionalString(fd.get("bookingUrl")),
    status: optionalString(fd.get("status")),
    notes: optionalString(fd.get("notes")),
  });
  let address = d.address || null;
  let lat = address ? parseOptionalNumber(d.lat) : null;
  let lng = address ? parseOptionalNumber(d.lng) : null;

  if (address && (lat == null || lng == null)) {
    const geocoded = await geocodeAddress(address);
    if (geocoded) {
      address = geocoded.address;
      lat = geocoded.lat;
      lng = geocoded.lng;
    } else {
      lat = null;
      lng = null;
    }
  }

  return {
    name: d.name,
    metier: d.metier as Metier[],
    type: (d.type as SalonType) || null,
    arrondissement: d.arrondissement || null,
    address,
    lat,
    lng,
    phone: d.phone || null,
    contactName: d.contactName || null,
    contactEmail: d.contactEmail || null,
    instagram: d.instagram || null,
    bookingTool: (d.bookingTool as BookingTool) || "NONE",
    bookingUrl: d.bookingUrl || null,
    status: (d.status as SalonStatus) || "A_VISITER",
    notes: d.notes || null,
  };
}

// Prisma throws P2002 when a unique index rejects a write; `target` names the
// column(s) that collided.
function isUniqueViolationOn(error: unknown, column: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: string; meta?: { target?: unknown } };
  if (e.code !== "P2002") return false;
  const target = e.meta?.target;
  return Array.isArray(target) ? target.includes(column) : target === column;
}

export async function createSalon(fd: FormData) {
  const me = await requireCurrentUser();

  // Double-submit guard. The form ships a token minted once per render, so every
  // click on the same form resolves to the same salon instead of another row.
  // The disabled button in SubmitButton stops the common case, but only this
  // unique key stops genuinely concurrent POSTs — which is what produced 32
  // copies of one salon in 74 seconds on 2026-06-15.
  const token = optionalString(fd.get("formToken"));
  const externalRef = token ? `manual:${token}` : null;

  if (externalRef) {
    const existing = await prisma.salon.findUnique({ where: { externalRef }, select: { id: true } });
    if (existing) redirect(`/salons/${existing.id}`);
  }

  const d = await parse(fd);

  let salon;
  try {
    salon = await prisma.salon.create({
      data: { ...d, slug: await uniqueSlug(d.name), source: "MANUAL", assignedToId: me.id, externalRef },
    });
  } catch (error) {
    // Lost a race against a concurrent submit of the same form: the winner
    // already created the salon, so land on it rather than showing an error.
    if (externalRef && isUniqueViolationOn(error, "externalRef")) {
      const winner = await prisma.salon.findUnique({ where: { externalRef }, select: { id: true } });
      if (winner) redirect(`/salons/${winner.id}`);
    }
    throw error;
  }

  revalidatePath("/salons");
  redirect(`/salons/${salon.id}`);
}

export async function updateSalon(id: string, fd: FormData) {
  const me = await assertCanAccessSalon(id);
  const d = await parse(fd);
  // Reassignment is manager/admin-only — enforced here, never trust the (hidden-for-reps) form field.
  const assignedToId = isManagerOrAdmin(me) ? optionalString(fd.get("assignedToId")) : undefined;
  // "Priorité du jour" checkbox: present → keep/pin for today, absent → clear.
  const priorityDate = fd.has("priorityToday") ? startOfDay() : null;
  if (assignedToId && !await prisma.user.findFirst({ where: { id: assignedToId, active: true } })) throw new Error("Le responsable doit être un membre actif.");
  const slug = await uniqueSlug(d.name, id);
  await prisma.$transaction(async tx => {
    await tx.salon.update({ where: { id }, data: { ...d, slug, priorityDate, ...(assignedToId ? { assignedToId } : {}) } });
    if (assignedToId) {
      await tx.salesTask.updateMany({ where: { salonId: id, doneAt: null }, data: { assignedToId } });
      await tx.reminder.updateMany({ where: { salonId: id, done: false, archivedAt: null }, data: { userId: assignedToId } });
      await tx.prospect.updateMany({ where: { salonId: id }, data: { assignedToId } });
    }
  });
  revalidatePath(`/salons/${id}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
  redirect(`/salons/${id}`);
}

// Toggle the "priorité du jour" pin. Pins for today, or clears if already active.
// Routes to the assignee's dashboard via the salon's assignedToId.
export async function setDailyPriority(salonId: string) {
  await assertCanAccessSalon(salonId);
  const salon = await prisma.salon.findUnique({ where: { id: salonId }, select: { priorityDate: true } });
  const priorityActive = isDailyPriorityActive(salon?.priorityDate);
  await prisma.salon.update({ where: { id: salonId }, data: { priorityDate: priorityActive ? null : startOfDay() } });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/dashboard");
  revalidatePath("/salons");
}

export async function changeStatus(salonId: string, fd: FormData) {
  await assertCanAccessSalon(salonId);
  await prisma.salon.update({ where: { id: salonId }, data: { status: fd.get("status") as SalonStatus, priorityDate: null } });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
}

/** Soft delete: hides the salon from the pipeline, keeps it auditable and un-mergeable. */
export async function archiveSalon(salonId: string) {
  await assertCanAccessSalon(salonId);
  await prisma.salon.update({
    where: { id: salonId },
    data: { archivedAt: new Date(), archiveNote: "Archivé depuis le CRM", priorityDate: null },
  });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/pipeline");
  revalidatePath("/pilotage");
  revalidatePath("/dashboard");
}

export async function restoreSalon(salonId: string) {
  await assertCanAccessSalon(salonId);
  await prisma.salon.update({
    where: { id: salonId },
    data: { archivedAt: null, archiveNote: null },
  });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/pipeline");
  revalidatePath("/pilotage");
  revalidatePath("/dashboard");
}

async function linkedFirebaseAccountsFor(salonId: string) {
  const salon = await prisma.salon.findUniqueOrThrow({
    where: { id: salonId },
    select: { name: true, contactEmail: true, onboardingJobs: { select: { accountUid: true, loginEmail: true } } },
  });
  const accounts = await findLinkedFirebaseAccounts(
    { uids: salon.onboardingJobs.map((j) => j.accountUid), emails: [salon.contactEmail, ...salon.onboardingJobs.map((j) => j.loginEmail)] },
    getFirebaseAuth(),
    async (uid) => {
      const profile = (await getFirestoreDb().collection("userProfile").doc(uid).get()).data();
      return profile?.enable === true || profile?.isActive === true;
    },
  );
  return { name: salon.name, accounts };
}

/** Pre-check for the delete button: is the lead tied to a Glaura account? */
export async function checkSalonDelete(salonId: string) {
  const user = await requireCurrentUser();
  if (user.role !== "ADMIN") throw new Error("Suppression réservée aux admins");
  return linkedFirebaseAccountsFor(salonId);
}

/**
 * Hard delete — activités, rappels et jobs partent en cascade avec le salon.
 * A lead linked to a Glaura (Firebase) account is deletable only once that
 * salon is deactivated in the admin (userProfile.enable/isActive), and only with the salon name typed as confirmation.
 */
export async function deleteSalon(salonId: string, confirmName?: string) {
  const user = await requireCurrentUser();
  if (user.role !== "ADMIN") throw new Error("Suppression réservée aux admins");
  const { name, accounts } = await linkedFirebaseAccountsFor(salonId);
  const blocker = salonDeleteBlocker(accounts, name, confirmName);
  if (blocker) throw new Error(blocker);
  await prisma.salon.delete({ where: { id: salonId } });
  revalidatePath("/salons");
  revalidatePath("/dashboard");
}

const CALENDAR_SALON_SELECT = {
  id: true,
  name: true,
  status: true,
  contactName: true,
  contactEmail: true,
  phone: true,
  address: true,
  instagram: true,
  notes: true,
  bookingTool: true,
  assignedTo: { select: { email: true } },
} as const;

const DEFAULT_DURATION_MIN = 45;

function parseDurationMin(raw: FormDataEntryValue | null): number {
  const n = Number(raw ?? DEFAULT_DURATION_MIN);
  return Number.isFinite(n) && n >= 15 && n <= 480 ? Math.round(n) : DEFAULT_DURATION_MIN;
}

function isChecked(raw: FormDataEntryValue | null): boolean {
  return raw === "on" || raw === "true";
}

export async function logActivity(salonId: string, fd: FormData) {
  const me = await assertCanAccessSalon(salonId);
  const type = fd.get("type") as ActivityType;
  const notes = (fd.get("notes") || "").toString().trim();
  const scheduledDate = (fd.get("scheduledDate") || "").toString().trim();
  const scheduledTime = (fd.get("scheduledTime") || "").toString().trim();
  const durationMin = parseDurationMin(fd.get("durationMin"));
  const scheduledAt = parseParisDateTimeInput(scheduledDate, scheduledTime);
  const syncCalendar = isChecked(fd.get("syncCalendar"));
  const inviteSalon = isChecked(fd.get("inviteSalon"));
  const withMeet = isChecked(fd.get("withMeet"));

  let calendarEventId: string | null = null;
  let calendarEventUrl: string | null = null;
  let meetUrl: string | null = null;
  let notice: string | null = null;

  if (isCalendarMeetingType(type) && scheduledAt && syncCalendar) {
    const salon = await prisma.salon.findUnique({ where: { id: salonId }, select: CALENDAR_SALON_SELECT });
    const organizerEmail = me.email ?? salon?.assignedTo?.email ?? null;
    if (salon && organizerEmail) {
      const calRes = await createSalonCalendarEvent({
        organizerEmail,
        type,
        withMeet,
        start: scheduledAt,
        durationMin,
        notes: notes || null,
        inviteSalon,
        salon,
      });
      if (calRes.ok) {
        calendarEventId = calRes.eventId || null;
        calendarEventUrl = calRes.htmlLink;
        meetUrl = calRes.meetUrl;
        notice = meetUrl
          ? `${ACTIVITY_LABEL[type]} ajoutée à Google Agenda avec lien Google Meet.`
          : "Événement ajouté à Google Agenda avec les infos du salon.";
      } else {
        notice = calRes.error;
      }
    }
  }

  const now = new Date();
  await prisma.activity.create({
    data: {
      salonId,
      userId: me.id,
      type,
      notes: notes || null,
      scheduledAt,
      durationMin: scheduledAt ? durationMin : null,
      calendarEventId,
      calendarEventUrl,
      meetUrl,
    },
  });
  await prisma.salon.update({
    where: { id: salonId },
    data: {
      lastContactedAt: now,
      priorityDate: null,
      ...(scheduledAt && scheduledAt > now ? { nextActionAt: scheduledAt } : {}),
    },
  });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
  if (notice) redirect(`/salons/${salonId}?activityNotice=${encodeURIComponent(notice)}`);
}

/**
 * Reschedules a planned activity (date, time, duration, notes). When it is linked to a
 * Google Calendar event, the event is updated in the organizer's agenda too; an unlinked
 * VISITE / VISIO / DEMO can optionally be pushed to Google Agenda at the same time.
 */
export async function updateActivity(salonId: string, activityId: string, fd: FormData) {
  const me = await assertCanAccessSalon(salonId);
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, salonId },
    select: { id: true, type: true, calendarEventId: true, user: { select: { email: true } } },
  });
  if (!activity) throw new Error("Activité introuvable");

  const scheduledAt = parseParisDateTimeInput(
    (fd.get("scheduledDate") || "").toString().trim(),
    (fd.get("scheduledTime") || "").toString().trim(),
  );
  if (!scheduledAt) throw new Error("Date et heure requises");
  const durationMin = parseDurationMin(fd.get("durationMin"));
  const notes = (fd.get("notes") || "").toString().trim() || null;

  const calendarFields: { calendarEventId?: string | null; calendarEventUrl?: string | null; meetUrl?: string | null } = {};
  let notice: string | null = null;

  if (isCalendarMeetingType(activity.type) && (activity.calendarEventId || isChecked(fd.get("syncCalendar")))) {
    const salon = await prisma.salon.findUniqueOrThrow({ where: { id: salonId }, select: CALENDAR_SALON_SELECT });
    // The event lives in the calendar of whoever created it.
    const organizerEmail = activity.user?.email ?? me.email ?? salon.assignedTo?.email ?? null;
    if (!organizerEmail) {
      notice = "Modification enregistrée au CRM — aucun agenda Google associé.";
    } else if (activity.calendarEventId) {
      const res = await updateSalonCalendarEvent({
        organizerEmail,
        eventId: activity.calendarEventId,
        type: activity.type,
        start: scheduledAt,
        durationMin,
        notes,
        salon,
      });
      if (res.ok) {
        calendarFields.calendarEventUrl = res.htmlLink;
        if (res.meetUrl) calendarFields.meetUrl = res.meetUrl;
        notice = "Rendez-vous modifié dans le CRM et dans Google Agenda.";
      } else {
        notice = res.error;
      }
    } else {
      const res = await createSalonCalendarEvent({
        organizerEmail,
        type: activity.type,
        withMeet: isChecked(fd.get("withMeet")),
        start: scheduledAt,
        durationMin,
        notes,
        inviteSalon: false,
        salon,
      });
      if (res.ok) {
        calendarFields.calendarEventId = res.eventId || null;
        calendarFields.calendarEventUrl = res.htmlLink;
        calendarFields.meetUrl = res.meetUrl;
        notice = "Rendez-vous modifié et ajouté à Google Agenda.";
      } else {
        notice = res.error;
      }
    }
  }

  await prisma.activity.update({
    where: { id: activity.id },
    data: { scheduledAt, durationMin, notes, ...calendarFields },
  });
  if (scheduledAt > new Date()) {
    await prisma.salon.update({ where: { id: salonId }, data: { nextActionAt: scheduledAt } });
  }
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
  redirect(`/salons/${salonId}?activityNotice=${encodeURIComponent(notice ?? "Rendez-vous modifié.")}`);
}

export async function addReminder(salonId: string, fd: FormData) {
  const me = await assertCanAccessSalon(salonId);
  const title = (fd.get("title") || "").toString().trim();
  const dueAt = new Date((fd.get("dueAt") || "").toString());
  if (!title || isNaN(dueAt.getTime())) return;
  const salon = await prisma.salon.findUniqueOrThrow({ where: { id: salonId }, select: { assignedToId: true } });
  await prisma.reminder.create({ data: { salonId, userId: salon.assignedToId ?? me.id, title, dueAt } });
  await prisma.salon.update({ where: { id: salonId }, data: { nextActionAt: dueAt, priorityDate: null } });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
}

export async function completeReminder(reminderId: string, salonId: string) {
  await assertCanAccessSalon(salonId);
  await prisma.$transaction([
    prisma.reminder.update({ where: { id: reminderId, salonId, archivedAt: null }, data: { done: true, doneAt: new Date() } }),
    prisma.salon.update({ where: { id: salonId }, data: { priorityDate: null } }),
  ]);
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
  revalidatePath("/taches");
}

const emailJobSchema = z.object({
  to: z.email(),
  templateId: z.string().trim().min(1),
  subject: z.string().trim().min(2).max(160),
  // Plaintext only: the operator edits the body of a TEXT template in the
  // composer. HTML bodies are rendered server-side from the stored template
  // (see renderHtmlEmailBody) and never travel through the form.
  body: z.string().trim().min(10).max(6000).optional(),
});

export async function queueFollowUpEmail(salonId: string, fd: FormData) {
  const me = await assertCanAccessSalon(salonId);
  const rawBody = (fd.get("body") || "").toString();
  const payload = emailJobSchema.parse({
    to: (fd.get("to") || "").toString().trim(),
    templateId: (fd.get("templateId") || "").toString(),
    subject: (fd.get("subject") || "").toString(),
    body: rawBody.trim() ? rawBody : undefined,
  });

  // Snapshot the key rather than trusting the client for it, so the job's
  // provenance can't be spoofed and survives a later rename of the template.
  const template = await prisma.emailTemplate.findUnique({
    where: { id: payload.templateId },
    select: { id: true, key: true, format: true, body: true },
  });
  if (!template) throw new Error("Modèle d'email introuvable");

  const isHtml = template.format === "HTML";
  const rendered = isHtml
    ? await renderHtmlEmailBody(salonId, template.body, payload.subject, payload.to, me)
    : null;
  if (!isHtml && !payload.body) throw new Error("Le message est vide");

  await prisma.emailJob.create({
    data: {
      salonId,
      requestedById: me.id,
      to: payload.to,
      from: defaultEmailFrom(),
      templateId: template.id,
      templateKey: template.key,
      subject: payload.subject,
      format: template.format,
      body: rendered ? rendered.html : payload.body!,
      bodyText: rendered ? rendered.text : null,
      status: "QUEUED",
    },
  });

  await prisma.salon.update({ where: { id: salonId }, data: { lastContactedAt: new Date(), priorityDate: null } });
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
}

/**
 * Renders an HTML template (« Compte prêt ») for one salon, server-side.
 *
 * The credentials never reach the browser: the composer previews a masked
 * password, and the real one is decrypted here, at send time, and audited on
 * the very job it belongs to — putting a credential in an outgoing email
 * deserves the same trail as revealing it on screen.
 */
async function renderHtmlEmailBody(
  salonId: string,
  templateBody: string,
  subject: string,
  recipient: string,
  user: { id: string; email?: string | null },
) {
  if (!canRevealOnboardingPassword(user)) throw new Error("Non authentifié");

  const salon = await prisma.salon.findUnique({ where: { id: salonId }, select: { name: true } });
  if (!salon) throw new Error("Salon introuvable");

  const account = await findCredentialJob(salonId);
  if (!account) {
    throw new Error("Ce salon n'a pas encore de compte onboardé — aucun identifiant à envoyer.");
  }

  const password = await decryptJobPassword(account.jobId);
  // No trail, no credential — same rule as revealOnboardingPassword.
  await auditPasswordReveal(account.jobId, user.id, user.email ?? null, {
    text: `Identifiants envoyés par email à ${recipient} par ${user.email ?? user.id}`,
  });

  const companyUserName = await fetchCompanyUserName(account.accountUid);
  const { html, text } = renderWelcomeEmail(
    {
      email: account.loginEmail ?? recipient,
      password,
      companyUserName,
      salonName: salon.name,
    },
    { subject, body: templateBody, source: "database" },
  );
  return { html, text };
}

// ── Email templates ──────────────────────────────────────────────
// Shared, org-wide sales copy edited from /modeles. Any signed-in user may
// change them, so every write is attributed and edits take effect immediately
// for the whole team.

const emailTemplateSchema = z.object({
  label: z.string().trim().min(2).max(60),
  subject: z.string().trim().min(2).max(160),
  format: z.enum(["TEXT", "HTML"]),
  // An HTML email is a full document: welcome-salon.html alone is ~35 KB, so the
  // plaintext cap would reject the very template this format exists for.
  body: z.string().trim().min(10).max(200_000),
});

function parseTemplateForm(fd: FormData) {
  return emailTemplateSchema.parse({
    label: (fd.get("label") || "").toString(),
    subject: (fd.get("subject") || "").toString(),
    format: (fd.get("format") || "TEXT").toString(),
    body: (fd.get("body") || "").toString(),
  });
}

export type UploadEmailImageResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Hosts an image for use in an HTML template and hands back its URL.
 *
 * An envelope rather than a throw: Next redacts server-action errors in
 * production, and "Format non supporté" is precisely the kind of message the
 * author needs to read. Open to any signed-in user, like editing a template.
 */
export async function uploadEmailImage(fd: FormData): Promise<UploadEmailImageResult> {
  await requireManager();

  const file = fd.get("file");
  if (!file || typeof file === "string") return { ok: false, error: "Aucun fichier" };

  try {
    const { url } = await storeEmailImage(file, Date.now());
    return { ok: true, url };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Envoi impossible" };
  }
}

export async function createEmailTemplate(fd: FormData) {
  const user = await requireManager();
  const payload = parseTemplateForm(fd);

  // New templates land at the end of the dropdown rather than silently ahead of
  // the ones the team already knows.
  const last = await prisma.emailTemplate.aggregate({ _max: { sortOrder: true } });

  await prisma.emailTemplate.create({
    data: {
      key: await uniqueEmailTemplateKey(payload.label),
      label: payload.label,
      subject: payload.subject,
      format: payload.format,
      body: payload.body,
      sortOrder: (last._max.sortOrder ?? 0) + 1,
      createdById: user.id,
    },
  });

  revalidatePath("/modeles");
}

export async function updateEmailTemplate(id: string, fd: FormData) {
  await requireManager();
  const payload = parseTemplateForm(fd);

  // `key` is deliberately not updated — EmailJob rows snapshot it.
  await prisma.emailTemplate.update({
    where: { id },
    data: { label: payload.label, subject: payload.subject, format: payload.format, body: payload.body },
  });

  revalidatePath("/modeles");
}

/** Soft delete: drops the template from the dropdown, keeps past jobs joinable. */
export async function archiveEmailTemplate(id: string) {
  await requireManager();

  const remaining = await prisma.emailTemplate.count({ where: { archivedAt: null } });
  if (remaining <= 1) throw new Error("Impossible d'archiver le dernier modèle — il en faut au moins un.");

  await prisma.emailTemplate.update({ where: { id }, data: { archivedAt: new Date() } });
  revalidatePath("/modeles");
}

export async function restoreEmailTemplate(id: string) {
  await requireManager();
  await prisma.emailTemplate.update({ where: { id }, data: { archivedAt: null } });
  revalidatePath("/modeles");
}

// Account-readiness: queue and start an onboarding job for the VPS engine.
// Gate: assigned rep or admin; status must be SIGNE unless admin overrides.
export async function triggerOnboarding(salonId: string) {
  const user = await requireCurrentUser();
  const salon = await prisma.salon.findUnique({ where: { id: salonId } });
  if (!salon) throw new Error("Salon introuvable");

  const blocker = prepareAccountBlocker(user, salon);
  if (blocker) throw new Error(blocker);
  if (!salon.bookingUrl) throw new Error("Aucune URL de réservation à scraper");

  // Enqueue-only: the out-of-process onboarding worker
  // (scripts/process-onboarding-jobs.ts) polls QUEUED rows and runs the
  // expand → extract → create-account pipeline. It reads everything it needs
  // (booking URL + CRM hints) from the salon row itself, so this action just
  // creates the job and returns. (The old inline `startOnboardingJob` spawn
  // was the stuck-QUEUED bug: it shelled out to a `claude` binary absent from
  // the Docker image.)
  await prisma.$transaction([
    prisma.onboardingJob.create({
      data: {
        salonId,
        requestedById: user.id,
        sourceUrl: salon.bookingUrl,
        sourceType: salon.bookingTool.toLowerCase(),
        status: "QUEUED",
      },
    }),
    prisma.salon.update({ where: { id: salonId }, data: { priorityDate: null } }),
  ]);
  revalidatePath(`/salons/${salonId}`);
  revalidatePath("/salons");
  revalidatePath("/dashboard");
}

/**
 * Human identity validation for a review-held self-serve signup.
 *
 * Weak Instagram name matches and booking-link claim conflicts (SMS signups
 * only hit the latter) stop at REVIEW_REQUIRED before any preview exists.
 * Approving re-queues the SAME job
 * with `identityApproved` so the worker re-runs the full pipeline treating
 * identity as settled — the booking-claim conflict check still applies.
 */
export async function approveProIdentityAndRetry(jobId: string) {
  const user = await requireCurrentUser();
  if (user.role !== "ADMIN") throw new Error("Réservé aux admins");

  const job = await prisma.onboardingJob.findUnique({
    where: { id: jobId },
    select: { id: true, salonId: true, status: true, config: true },
  });
  if (!job) throw new Error("Job d'onboarding introuvable");
  if (job.status !== "REVIEW_REQUIRED") throw new Error("Ce job n'attend pas de vérification d'identité");

  const config = job.config && typeof job.config === "object" && !Array.isArray(job.config)
    ? (job.config as Record<string, unknown>)
    : {};
  await prisma.$transaction(async (tx) => {
    // Status-guarded claim: a double-click or a concurrent approve after the
    // worker already picked the job up must not flip PROCESSING back to QUEUED.
    const requeued = await tx.onboardingJob.updateMany({
      where: { id: job.id, status: "REVIEW_REQUIRED" },
      data: {
        status: "QUEUED",
        startedAt: null,
        finishedAt: null,
        error: null,
        config: { ...config, identityApproved: true },
      },
    });
    if (requeued.count !== 1) throw new Error("Ce job a déjà été relancé");
    await tx.salon.update({
      where: { id: job.salonId },
      data: { accountStatusLabel: "pro_preview" },
    });
    await tx.activity.create({
      data: {
        salonId: job.salonId,
        userId: user.id,
        type: "NOTE",
        notes: "Identité validée manuellement — onboarding relancé.",
      },
    });
  });
  revalidatePath(`/salons/${job.salonId}`);
  revalidatePath("/onboarding");
}

export type RevealPasswordResult = { ok: true; password: string } | { ok: false; error: string };

/**
 * Decrypts an onboarded account's password for one-off display in the CRM.
 *
 * The plaintext exists only in this action's return value — it is never part of
 * the salon page's payload, so a password stays encrypted at rest and out of the
 * HTML until someone deliberately asks for it. Every successful reveal writes an
 * OnboardingJobEvent so there is a trail of who read which credential and when.
 *
 * Returns an envelope instead of throwing: Next.js redacts server-action errors
 * in production, so a thrown message would reach the operator as a generic
 * "an error occurred" with no way to tell "not your salon" from "key missing".
 *
 * Deliberately does NOT revalidatePath: re-rendering the salon page would wipe
 * the revealed value out of the client component holding it.
 */
export async function revealOnboardingPassword(jobId: string): Promise<RevealPasswordResult> {
  const user = await currentUser();
  if (!canRevealOnboardingPassword(user)) return { ok: false, error: "Non authentifié" };

  const job = await prisma.onboardingJob.findUnique({
    where: { id: jobId },
    select: { id: true, loginPassword: true, salon: { select: { assignedToId: true } } },
  });
  if (!job) return { ok: false, error: "Job d'onboarding introuvable" };
  if (!isManagerOrAdmin(user) && job.salon.assignedToId !== user.id) return { ok: false, error: "Accès réservé au commercial responsable du salon." };
  if (!job.loginPassword) return { ok: false, error: "Aucun mot de passe enregistré pour ce job" };

  let password: string;
  try {
    password = decrypt(job.loginPassword);
  } catch {
    // Wrong/rotated ENCRYPTION_KEY, or a row written before encryption landed.
    // Never surface the ciphertext or the underlying crypto error to the UI.
    return { ok: false, error: "Déchiffrement impossible — vérifie ENCRYPTION_KEY sur le serveur" };
  }

  try {
    await auditPasswordReveal(jobId, user.id, user.email ?? null);

  } catch {
    // No trail, no credential.
    return { ok: false, error: "Journalisation impossible — mot de passe non affiché" };
  }

  return { ok: true, password };
}

/**
 * Appends a `password_revealed` event to the job's log. Sequences are unique
 * per job, so two reveals racing for the same number is a real (if unlikely)
 * outcome — retry on collision rather than failing a legitimate reveal.
 *
 * An audit write that fails must fail the reveal: silently handing out a
 * credential with no trail is exactly what this event exists to prevent.
 */
async function auditPasswordReveal(
  jobId: string,
  userId: string,
  userEmail: string | null,
  // Emailing the credential is the same event with a different story: keeping
  // the type identical means one query still finds every time a password left
  // the CRM, however it left.
  options: { text?: string } = {},
): Promise<void> {
  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const agg = await prisma.onboardingJobEvent.aggregate({ where: { jobId }, _max: { sequence: true } });
    try {
      await prisma.onboardingJobEvent.create({
        data: {
          jobId,
          sequence: (agg._max.sequence ?? 0) + 1,
          stream: "system",
          type: "password_revealed",
          level: "info",
          text: options.text ?? `Mot de passe révélé par ${userEmail ?? userId}`,
          data: { userId, userEmail },
        },
      });
      return;
    } catch (error) {
      const isSequenceCollision = (error as { code?: string } | undefined)?.code === "P2002";
      if (!isSequenceCollision || attempt === MAX_ATTEMPTS) throw error;
    }
  }
}
