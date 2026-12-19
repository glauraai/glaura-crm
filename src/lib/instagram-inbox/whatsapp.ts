import { prisma } from "@/lib/db";
import { canonicalizePhone, waDigits } from "@/lib/phone";
import { callBackend } from "./backend";

export const WHATSAPP_KEY = "crm_whatsapp";
export const WHATSAPP_CONVERSATION_PREFIX = `${WHATSAPP_KEY}:`;
export const whatsappInboxEnabled = () => process.env.CRM_WHATSAPP_INBOX?.trim() === "true";

const SEND_MESSAGES = { WINDOW_CLOSED: "La fenêtre de réponse de 24 heures est fermée." };
const SEND_ERROR = "L’envoi WhatsApp a échoué. Réessayez dans quelques instants.";

// Sends through the gateway; the 24h window and the Meta call live there.
export async function sendWhatsappText(to: string, text: string) {
  return callBackend<{ messageId: string }>("/crm/whatsapp/send", { to, text }, SEND_MESSAGES, SEND_ERROR);
}

// Link an unlinked WhatsApp conversation to the one non-archived salon with the same number. Ambiguous or no match: leave it.
export async function linkWhatsappSalon(conversationId: string, waId: string) {
  const target = waDigits(waId);
  if (!target) return null;
  const conversation = await prisma.instagramConversation.findUnique({ where: { id: conversationId }, select: { salonId: true } });
  if (!conversation || conversation.salonId) return null;
  const candidates = await prisma.$queryRaw<{ id: string; phone: string }[]>`SELECT id, phone FROM "Salon" WHERE "archivedAt" IS NULL AND phone IS NOT NULL AND salon_phone_canonical(phone) = ${canonicalizePhone(waId)}`;
  const matches = candidates.filter(s => waDigits(s.phone) === target);
  if (matches.length !== 1) return null;
  await prisma.instagramConversation.updateMany({ where: { id: conversationId, salonId: null }, data: { salonId: matches[0].id } });
  return matches[0].id;
}
