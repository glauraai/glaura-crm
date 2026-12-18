"use server";
import { z } from "zod";
import { requireAdmin, requireMember } from "@/lib/access";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const bookingUrl = z.union([z.literal("").transform(() => null), z.url({ protocol: /^https$/ })]).default(null);
const memberRole = z.enum(["COMMERCIAL", "MANAGER", "ADMIN"]);

export async function saveMember(fd: FormData) {
  const me = await requireAdmin();
  let error: string | null = null;
  try {
    const d = z.object({
      email: z.email().transform(s => s.trim().toLowerCase()),
      name: z.string().trim().min(1).max(100),
      role: memberRole.default("COMMERCIAL"),
      bookingUrl,
    }).parse(Object.fromEntries(fd));
    if (await prisma.user.findUnique({ where: { email: d.email } })) throw new Error("Ce membre existe déjà. Gérez son accès ci-dessous.");
    await prisma.user.create({ data: { ...d, active: true, accessGrantedAt: new Date() } });
  } catch (e) { error = e instanceof z.ZodError ? "Saisissez un nom, une adresse email, un rôle et un lien de rendez-vous (https) valides." : e instanceof Error ? e.message : "Impossible d’ajouter ce membre."; }
  void me;
  revalidatePath("/administration");
  redirect(`/administration${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function setMemberRole(fd: FormData) {
  const me = await requireAdmin();
  let error: string | null = null;
  try {
    const d = z.object({ id: z.string().min(1), role: memberRole }).parse(Object.fromEntries(fd));
    if (d.id === me.id && d.role !== "ADMIN") throw new Error("Vous ne pouvez pas retirer vos propres droits administrateur.");
    await prisma.user.update({ where: { id: d.id }, data: { role: d.role } });
  } catch (e) {
    error = e instanceof Error ? e.message : "Impossible de modifier ce rôle.";
  }
  revalidatePath("/administration");
  redirect(`/administration${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function setMemberFounder(fd: FormData) {
  await requireAdmin();
  const id = z.string().min(1).parse(fd.get("id"));
  await prisma.user.update({ where: { id }, data: { isFounder: fd.get("isFounder") === "true" } });
  revalidatePath("/administration");
}

export async function setMemberOutbound(fd: FormData) {
  await requireAdmin();
  const id = z.string().min(1).parse(fd.get("id"));
  await prisma.user.update({ where: { id }, data: { outboundAccess: fd.get("outboundAccess") === "true" } });
  revalidatePath("/administration");
}

export async function saveTierRoutingConfig(fd: FormData) {
  const me = await requireAdmin();
  const d = z.object({
    founderDailyCap: z.coerce.number().int().min(0).max(200),
    repDailyCap: z.coerce.number().int().min(0).max(200),
  }).parse(Object.fromEntries(fd));
  const data = { ...d, tierRoutingEnabled: fd.get("tierRoutingEnabled") === "on", updatedById: me.id };
  await prisma.crmAutomationConfig.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  revalidatePath("/administration");
}

export async function setMemberBookingUrl(fd: FormData) {
  await requireAdmin();
  const d = z.object({ id: z.string().min(1), bookingUrl }).parse(Object.fromEntries(fd));
  await prisma.user.update({ where: { id: d.id }, data: { bookingUrl: d.bookingUrl } });
  revalidatePath("/administration");
}

/** A member sets their own demo booking link (Google appointment schedule…). */
export async function setMyBookingUrl(fd: FormData) {
  const me = await requireMember();
  const parsed = bookingUrl.safeParse(fd.get("bookingUrl") ?? "");
  if (parsed.success) {
    await prisma.user.update({ where: { id: me.id }, data: { bookingUrl: parsed.data } });
    revalidatePath("/liens");
  }
  redirect(parsed.success ? "/liens" : `/liens?error=${encodeURIComponent("Saisissez un lien https valide, par exemple https://calendar.app.google/…")}`);
}

export async function setMemberActive(fd: FormData) {
  const me = await requireAdmin();
  const id = z.string().min(1).parse(fd.get("id"));
  if (id === me.id) throw new Error("Vous ne pouvez pas désactiver votre propre compte.");
  const active = fd.get("active") === "true";
  await prisma.user.update({ where: { id }, data: { active, ...(active ? { accessGrantedAt: new Date() } : {}) } });
  revalidatePath("/administration"); revalidatePath("/prospection");
}

export async function transferMemberWork(fd: FormData) {
  await requireAdmin();
  const d = z.object({ from: z.string().min(1), to: z.string().min(1) }).parse(Object.fromEntries(fd));
  if (d.from === d.to) throw new Error("Choisissez deux membres différents.");
  if (!await prisma.user.findFirst({ where: { id: d.to, active: true } })) throw new Error("Le nouveau responsable doit être actif.");
  await prisma.$transaction(async tx => {
    await tx.salon.updateMany({ where: { assignedToId: d.from }, data: { assignedToId: d.to } });
    // Legacy prospect ownership can come from the round instead of the prospect.
    await tx.prospect.updateMany({ where: { OR: [{ assignedToId: d.from }, { assignedToId: null, tournee: { assignedToId: d.from } }] }, data: { assignedToId: d.to } });
    await tx.tournee.updateMany({ where: { assignedToId: d.from }, data: { assignedToId: d.to } });
    await tx.salesTask.updateMany({ where: { assignedToId: d.from, doneAt: null }, data: { assignedToId: d.to } });
    await tx.reminder.updateMany({ where: { userId: d.from, done: false, archivedAt: null }, data: { userId: d.to } });
  });
  revalidatePath("/administration"); revalidatePath("/prospection"); revalidatePath("/taches"); revalidatePath("/salons"); revalidatePath("/dashboard");
}
