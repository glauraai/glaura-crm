"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireInstagramAdmin } from "@/lib/access";
import { prisma } from "@/lib/db";
import { parseTriggerForm } from "./schema";

const done = (query = "") => { revalidatePath("/automatisations"); redirect(`/automatisations${query}`); };
const fail = (message: string): never => redirect(`/automatisations?error=${encodeURIComponent(message)}`);
const idOf = (fd: FormData) => String(fd.get("id") ?? "");

export async function saveCommentTrigger(fd: FormData) {
  const user = await requireInstagramAdmin();
  const parsed = parseTriggerForm(fd);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Déclencheur invalide.");
  const id = idOf(fd);
  if (id) {
    const updated = await prisma.commentTrigger.updateMany({ where: { id }, data: parsed.data });
    if (!updated.count) return fail("Déclencheur introuvable.");
  } else {
    // Always created OFF: it must be switched on explicitly after review.
    await prisma.commentTrigger.create({ data: { ...parsed.data, enabled: false, createdById: user.id } });
  }
  return done("?saved=1");
}

export async function toggleCommentTrigger(fd: FormData) {
  await requireInstagramAdmin();
  const id = idOf(fd);
  const current = await prisma.commentTrigger.findUnique({ where: { id }, select: { enabled: true } });
  if (!current) return fail("Déclencheur introuvable.");
  await prisma.commentTrigger.update({ where: { id }, data: current.enabled ? { enabled: false } : { enabled: true, enabledAt: new Date() } });
  return done();
}

export async function deleteCommentTrigger(fd: FormData) {
  await requireInstagramAdmin();
  await prisma.commentTrigger.deleteMany({ where: { id: idOf(fd) } });
  return done();
}
