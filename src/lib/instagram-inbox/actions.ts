"use server";
import { z } from "zod";
import { requireInboxMember, requireInstagramAdmin } from "@/lib/access";
import { canAccessConversation } from "./scope";
import { prisma } from "@/lib/db";
import { latestIncoming, queueLeadQualification, requireLatestIncoming, persistQualification } from "./qualification-jobs";
import { currentQualification, temperatureSchema } from "./qualification";
import { requestInstagramSync } from "./jobs";
import { inboxConfig, metaRequest } from "./client";
import { storeInstagramMessage } from "./store";
import { instagramReplyAllowed } from "./security";
import { inboxHref } from "./tracking";
import { sendWhatsappText, WHATSAPP_CONVERSATION_PREFIX, WHATSAPP_KEY } from "./whatsapp";
import { parisDeadline } from "@/lib/crm-format";
import { uniqueSalonSlug } from "@/lib/slugs";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

async function inboxAction(fd: FormData, work: (id: string, user: Awaited<ReturnType<typeof requireInboxMember>>) => Promise<void>, authorize = requireInstagramAdmin) {
  const user = await authorize();
  const id = typeof fd.get("conversationId") === "string" ? String(fd.get("conversationId")) : "";
  let error: string | null = null;
  try { await work(id, user); } catch (e) { error = e instanceof z.ZodError ? "Vérifiez les champs du formulaire." : e instanceof Error ? e.message : "Opération impossible."; }
  revalidatePath("/instagram"); revalidatePath("/whatsapp"); revalidatePath("/taches"); revalidatePath("/salons");
  const location = inboxHref(Object.fromEntries(new URLSearchParams(String(fd.get("returnQuery") || ""))), { conversation: id }, id.startsWith(WHATSAPP_CONVERSATION_PREFIX) ? "/whatsapp" : "/instagram");
  redirect(`${location}${error ? `${location.includes("?") ? "&" : "?"}error=${encodeURIComponent(error)}` : ""}`);
}

export async function syncInstagramInbox(fd: FormData) {
  return inboxAction(fd, async () => {
    await requestInstagramSync();
  });
}

// Open to every member: a rep can only answer conversations of their own account (or of salons assigned to them).
export async function replyInstagram(fd: FormData) {
  return inboxAction(fd, async (id, user) => {
    const text = z.string().trim().min(1).max(1000).parse(fd.get("text"));
    const conversation = await prisma.instagramConversation.findUniqueOrThrow({ where: { id }, include: { salon: { select: { assignedToId: true } } } });
    if (!canAccessConversation(user, conversation)) throw new Error("Accès refusé à cette conversation Instagram.");
    if (conversation.channel === "whatsapp") {
      if (!instagramReplyAllowed(conversation.lastInboundAt)) throw new Error("La fenêtre de réponse de 24 heures est fermée.");
      const sent = await sendWhatsappText(conversation.participantId, text);
      await storeInstagramMessage(WHATSAPP_KEY, { id: sent.messageId, participantId: conversation.participantId, incoming: false, text, sentAt: new Date(), channel: "whatsapp" }, { providerKey: WHATSAPP_KEY, ownerUserId: null });
      return;
    }
    if (!instagramReplyAllowed(conversation.lastInboundAt)) throw new Error("La fenêtre de réponse de 24 heures est fermée. Consultez Instagram pour les autres possibilités de réponse.");
    const config = await inboxConfig(conversation.providerKey);
    if (!config) throw new Error("Connexion non configurée.");
    const sent = await metaRequest<{ message_id: string }>(`${config.accountId}/messages`, { method: "POST", body: { recipient: { id: conversation.participantId }, message: { text } } }, config);
    await storeInstagramMessage(config.accountId, { id: sent.message_id, participantId: conversation.participantId, incoming: false, text, sentAt: new Date() }, { providerKey: config.providerKey ?? null, ownerUserId: config.ownerUserId ?? null });
  }, requireInboxMember);
}

export async function linkInstagramSalon(fd: FormData) {
  return inboxAction(fd, async id => {
    const conversation = await prisma.instagramConversation.findUniqueOrThrow({ where: { id } });
    const salonId = String(fd.get("salonId") || "");
    if (salonId) {
      if (!await prisma.salon.findFirst({ where: { id: salonId, archivedAt: null } })) throw new Error("Salon introuvable.");
      await prisma.instagramConversation.update({ where: { id }, data: { salonId } });
    } else {
      const name = z.string().trim().min(1).max(200).parse(fd.get("name"));
      if (conversation.salonId) throw new Error("Cette conversation est déjà liée à un salon.");
      const whatsapp = conversation.channel === "whatsapp";
      const handle = whatsapp ? null : normalizeInstagramHandle(conversation.username);
      if (handle && await prisma.salon.findFirst({ where: { instagram: handle, archivedAt: null } })) throw new Error("Un salon porte déjà ce compte Instagram. Recherchez-le et liez-le à la conversation.");
      await prisma.$transaction(async tx => {
        const salon = await tx.salon.create({ data: { name, slug: await uniqueSalonSlug(name), instagram: handle, ...(whatsapp ? { phone: conversation.phone } : {}), source: "MANUAL", sourceLabel: whatsapp ? "WhatsApp — message entrant" : "Instagram — message entrant" } });
        await tx.instagramConversation.update({ where: { id }, data: { salonId: salon.id } });
      });
    }
    const linked = await prisma.instagramConversation.findUniqueOrThrow({ where: { id } });
    const incoming = await latestIncoming(id);
    if (linked.salonId && currentQualification(linked, incoming)) await prisma.salon.updateMany({ where: { id: linked.salonId, archivedAt: null }, data: { leadTemperature: linked.qualification } });
  });
}

export async function createTaskFromInstagram(fd: FormData) {
  return inboxAction(fd, async id => {
    const d = z.object({ requestKey: z.uuid(), title: z.string().trim().min(1).max(200), context: z.string().trim().max(4000), assignedToId: z.string().min(1), dueAt: z.string() }).parse(Object.fromEntries(fd));
    const conversation = await prisma.instagramConversation.findUniqueOrThrow({ where: { id } });
    if (!conversation.salonId) throw new Error("Liez d’abord cette conversation à un salon.");
    const sourceMessage = await requireLatestIncoming(id, fd.get("sourceMessageId"), fd.get("sourceMessageHash"));
    if (!await prisma.user.findFirst({ where: { id: d.assignedToId, active: true } })) throw new Error("Choisissez un responsable actif.");
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "InstagramConversation" WHERE id = ${id} FOR UPDATE`;
      const currentConversation = await tx.instagramConversation.findUniqueOrThrow({ where: { id } });
      if (currentConversation.salonId !== conversation.salonId) throw new Error("Le salon lié a changé. Actualisez la conversation avant de créer la tâche.");
      const currentMessage = await tx.instagramMessage.findFirst({ where: { conversationId: id, incoming: true }, orderBy: [{ sentAt: "desc" }, { id: "desc" }] });
      if (currentMessage?.id !== sourceMessage.id || currentMessage.text !== sourceMessage.text) throw new Error("Un nouveau message est arrivé. Actualisez la conversation avant de créer la tâche.");
      const salon = await tx.salon.findUniqueOrThrow({ where: { id: conversation.salonId! } });
      if (salon.assignedToId && salon.assignedToId !== d.assignedToId) throw new Error("Choisissez le responsable du salon ou réattribuez sa fiche avant de créer la tâche.");
      await tx.salon.update({ where: { id: salon.id }, data: { assignedToId: d.assignedToId, ...(currentQualification(currentConversation, sourceMessage) ? { leadTemperature: currentConversation.qualification } : {}) } });
      await tx.salesTask.upsert({ where: { requestKey: d.requestKey }, update: {}, create: { requestKey: d.requestKey, title: d.title, context: d.context || null, dueAt: parisDeadline(d.dueAt), assignedToId: d.assignedToId, salonId: salon.id, instagramConversationId: id, instagramMessageId: sourceMessage.id } });
    });
  });
}

export async function setInstagramConversationState(fd: FormData) {
  return inboxAction(fd, async id => {
    const state = z.enum(["open", "waiting", "done"]).parse(fd.get("state"));
    await prisma.instagramConversation.update({ where: { id }, data: {
      resolvedAt: state === "done" ? new Date() : null,
      waitingAt: state === "waiting" ? new Date() : null,
    } });
  });
}

export async function qualifyInstagramLead(fd: FormData) {
  return inboxAction(fd, async id => { await queueLeadQualification(id, fd.get("sourceMessageId"), fd.get("sourceMessageHash")); });
}

export async function overrideInstagramQualification(fd: FormData) {
  return inboxAction(fd, async id => {
    const temperature = temperatureSchema.parse(fd.get("temperature"));
    const message = await requireLatestIncoming(id, fd.get("sourceMessageId"), fd.get("sourceMessageHash"));
    const actions = { CHAUD: "Proposer un rendez-vous ou une démonstration", TIEDE: "Préciser les besoins et répondre aux questions du salon", A_RECONTACTER: "Planifier une relance à la date convenue", FROID: "Clôturer la prospection et respecter le refus du salon" };
    const saved = await persistQualification(id, message, { temperature, reason: "Qualification ajustée manuellement par l’administration.", action: actions[temperature], confidence: "HIGH" }, "MANUAL");
    if (!saved) throw new Error("Le message a changé. Actualisez la conversation avant de qualifier le lead.");
  });
}
