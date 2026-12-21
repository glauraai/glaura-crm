"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireOutboundAccess } from "@/lib/access";
import { prisma } from "@/lib/db";
import { countSentToday, findValidCandidate, getConfig } from "./ig-outbound";

const SKIP_REASONS = ["MAUVAIS_COMPTE", "DEJA_CLIENT", "FERME", "AUTRE"] as const;

export async function markDmSent(fd: FormData) {
  const me = await requireOutboundAccess();
  const { prospectId, text } = z.object({ prospectId: z.string().min(1), text: z.string().trim().max(1000).optional() }).parse(Object.fromEntries(fd));
  const [{ cap }, sentToday] = await Promise.all([getConfig(), countSentToday()]);
  if (sentToday >= cap) throw new Error("Quota du jour atteint — reviens demain.");
  const candidate = await findValidCandidate(prospectId);
  if (!candidate) throw new Error("Ce salon n’est plus éligible à un DM sortant.");
  try {
    await prisma.outboundDm.create({
      // Record what the operator actually wrote; the template text only when the draft was left empty.
      data: { prospectId, handle: candidate.handle, text: text || candidate.text, status: "SENT", sentAt: new Date(), sentById: me.id },
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e; // double click: already recorded
  }
  revalidatePath("/outbound");
}

export async function skipDm(fd: FormData) {
  await requireOutboundAccess();
  const d = z.object({ prospectId: z.string().min(1), reason: z.enum(SKIP_REASONS) }).parse(Object.fromEntries(fd));
  const candidate = await findValidCandidate(d.prospectId);
  if (candidate) {
    try {
      await prisma.outboundDm.create({
        data: { prospectId: d.prospectId, handle: candidate.handle, text: candidate.text, status: "SKIPPED", skipReason: d.reason },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  revalidatePath("/outbound");
}

export async function saveIgOutboundConfig(fd: FormData) {
  const me = await requireAdmin();
  const d = z.object({
    igOutboundDailyCap: z.coerce.number().int().min(1).max(100),
    igOutboundTemplate: z.string().max(1000),
  }).parse(Object.fromEntries(fd));
  const data = { igOutboundDailyCap: d.igOutboundDailyCap, igOutboundTemplate: d.igOutboundTemplate.trim() || null, updatedById: me.id };
  await prisma.crmAutomationConfig.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  revalidatePath("/administration");
  revalidatePath("/outbound");
}
