"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { isManagerOrAdmin, requireMember } from "@/lib/access";
import { parisDateInput } from "@/lib/crm-format";
import { parseStopRefs } from "./refs";
import { resolveAccessibleStops } from "./selection";
import { TOUR_OUTCOMES, isTourOutcome } from "./outcomes";

type Viewer = { id: string; role?: string | null };
type Attempt<T> = { value: T } | { error: string };

async function attempt<T>(work: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { value: await work() };
  } catch (e) {
    return { error: e instanceof z.ZodError ? "Vérifiez les champs du formulaire." : e instanceof Error ? e.message : "Erreur inattendue." };
  }
}

const withError = (path: string, error: string) => `${path}?error=${encodeURIComponent(error)}`;
const idField = z.string().min(1).max(60).regex(/^[A-Za-z0-9_-]+$/);

// Where an error banner is shown for a stop-level action.
function tourPath(fd: FormData) {
  const parsed = idField.safeParse(fd.get("tourneeId"));
  return parsed.success ? `/tournees/${parsed.data}` : "/tournees";
}

function refresh(tourneeId?: string) {
  revalidatePath("/tournees");
  if (tourneeId) revalidatePath(`/tournees/${tourneeId}`);
}

const canEditTour = (user: Viewer, tour: { assignedToId: string | null }) => isManagerOrAdmin(user) || tour.assignedToId === user.id;

async function ownedTour(user: Viewer, id: string) {
  const tour = await prisma.tournee.findUnique({ where: { id }, select: { id: true, zone: true, assignedToId: true } });
  if (!tour || !canEditTour(user, tour)) throw new Error("Tournée introuvable.");
  return tour;
}

async function ownedStop(user: Viewer, id: string) {
  const stop = await prisma.tourStop.findUnique({
    where: { id },
    select: { id: true, tourneeId: true, salonId: true, status: true, tournee: { select: { assignedToId: true } } },
  });
  if (!stop || !canEditTour(user, stop.tournee)) throw new Error("Étape introuvable.");
  return stop;
}

function parseTourDate(raw: FormDataEntryValue | null) {
  const value = typeof raw === "string" && raw ? raw : parisDateInput();
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error("Date invalide.");
  return date;
}

async function appendToTour(user: Viewer, tourneeId: string, drafts: { prospectId: string | null; salonId: string | null }[]) {
  const tour = await prisma.tournee.findFirst({
    where: { id: tourneeId, assignedToId: user.id, zone: null, stops: { some: { status: "A_FAIRE" } } },
    select: { id: true, stops: { select: { prospectId: true, salonId: true, position: true } } },
  });
  if (!tour) throw new Error("Cette tournée n’est plus ouverte.");
  const taken = new Set(tour.stops.map((s) => s.prospectId ?? s.salonId));
  const fresh = drafts.filter((d) => !taken.has(d.prospectId ?? d.salonId));
  const start = tour.stops.reduce((max, s) => Math.max(max, s.position), -1) + 1;
  if (fresh.length) await prisma.tourStop.createMany({ data: fresh.map((d, i) => ({ ...d, tourneeId: tour.id, position: start + i })) });
  return tour.id;
}

export async function createTourFromSelection(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const refs = parseStopRefs(fd.getAll("stop").filter((v): v is string => typeof v === "string"));
    const drafts = await resolveAccessibleStops(user, refs);
    if (!drafts.length) throw new Error("Aucun salon sélectionné (ou aucun accessible).");
    const existing = idField.safeParse(fd.get("tourneeId"));
    if (existing.success) return appendToTour(user, existing.data, drafts);
    const name = z.string().trim().max(120).parse(fd.get("name") ?? "");
    const tour = await prisma.tournee.create({
      data: {
        name: name || null,
        date: parseTourDate(fd.get("date")),
        zone: null,
        assignedToId: user.id,
        stops: { create: drafts.map((d, position) => ({ ...d, position })) },
      },
      select: { id: true },
    });
    return tour.id;
  });
  if ("error" in result) redirect(withError("/tournees", result.error));
  refresh(result.value);
  redirect(`/tournees/${result.value}`);
}

const resultSchema = z.object({
  stopId: idField,
  status: z.enum(["FAIT", "PASSE"]),
  channel: z.enum(["APPEL", "VISITE"]).default("VISITE"),
  outcome: z.string().default(""),
  note: z.string().default(""),
});

export async function recordStopResult(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const d = resultSchema.parse({ stopId: fd.get("stopId"), status: fd.get("status"), channel: fd.get("channel") ?? undefined, outcome: fd.get("outcome") ?? undefined, note: fd.get("note") ?? undefined });
    if (d.outcome && !isTourOutcome(d.outcome)) throw new Error("Résultat inconnu.");
    const note = d.note.trim().slice(0, 2000) || null;
    const stop = await ownedStop(user, d.stopId);
    const outcome = d.outcome && isTourOutcome(d.outcome) ? d.outcome : null;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.tourStop.updateMany({
        where: { id: stop.id, status: "A_FAIRE" },
        data: { status: d.status, channel: d.status === "FAIT" ? d.channel : null, outcome: d.status === "FAIT" ? outcome : null, note, doneAt: new Date() },
      });
      if (!claimed.count) throw new Error("Cette étape est déjà enregistrée.");
      if (d.status === "FAIT" && stop.salonId) {
        await tx.activity.create({
          data: { salonId: stop.salonId, userId: user.id, type: d.channel, outcome: outcome ? TOUR_OUTCOMES[outcome] : null, notes: note, source: "MANUAL" },
        });
      }
    });
    return stop.tourneeId;
  });
  if ("error" in result) redirect(withError(tourPath(fd), result.error));
  refresh(result.value);
}

export async function reopenStop(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const stop = await ownedStop(user, idField.parse(fd.get("stopId")));
    await prisma.tourStop.update({ where: { id: stop.id }, data: { status: "A_FAIRE", doneAt: null, outcome: null, channel: null } });
    return stop.tourneeId;
  });
  if ("error" in result) redirect(withError(tourPath(fd), result.error));
  refresh(result.value);
}

export async function moveStop(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const stopId = idField.parse(fd.get("stopId"));
    const direction = z.enum(["up", "down"]).parse(fd.get("direction"));
    const stop = await ownedStop(user, stopId);
    await prisma.$transaction(async (tx) => {
      const siblings = await tx.tourStop.findMany({ where: { tourneeId: stop.tourneeId }, orderBy: { position: "asc" }, select: { id: true, position: true } });
      const index = siblings.findIndex((s) => s.id === stop.id);
      const other = siblings[direction === "up" ? index - 1 : index + 1];
      if (index < 0 || !other) return;
      await tx.tourStop.update({ where: { id: stop.id }, data: { position: other.position } });
      await tx.tourStop.update({ where: { id: other.id }, data: { position: siblings[index].position } });
    });
    return stop.tourneeId;
  });
  if ("error" in result) redirect(withError(tourPath(fd), result.error));
  refresh(result.value);
}

export async function removeStop(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const stop = await ownedStop(user, idField.parse(fd.get("stopId")));
    await prisma.tourStop.delete({ where: { id: stop.id } });
    return stop.tourneeId;
  });
  if ("error" in result) redirect(withError(tourPath(fd), result.error));
  refresh(result.value);
}

export async function deleteTour(fd: FormData) {
  const user = await requireMember();
  const result = await attempt(async () => {
    const tour = await ownedTour(user, idField.parse(fd.get("tourneeId")));
    if (tour.zone !== null) throw new Error("Les tournées automatiques ne peuvent pas être supprimées ici.");
    await prisma.tournee.delete({ where: { id: tour.id } });
    return tour.id;
  });
  if ("error" in result) redirect(withError(tourPath(fd), result.error));
  refresh();
  redirect("/tournees");
}
