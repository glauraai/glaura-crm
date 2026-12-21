import type { Prisma } from "@/generated/prisma/client";
import { hasInstagramDesk } from "@/lib/roles";

type Viewer = { id: string; role?: string | null };
type ConversationAccess = { ownerUserId?: string | null; providerKey?: string | null; channel?: string | null; salon?: { assignedToId?: string | null } | null };

/** providerKey of the main Glaura account (@glaura.pro), connected from the CRM. */
function mainProviderKey(): string | null {
  return process.env.CRM_INSTAGRAM_PROVIDER_ID?.trim() || null;
}

/** The shared Glaura inbox: legacy threads (no owner) and the main account's own provider, plus the viewer's own account. */
function deskInstagramScope(user: Viewer): Prisma.InstagramConversationWhereInput {
  const main = mainProviderKey();
  return { channel: "instagram", OR: [{ ownerUserId: null }, ...(main ? [{ providerKey: main }] : []), { ownerUserId: user.id }] };
}

// Desk (admins, managers, the Instagram-only login): the @glaura.pro inbox (+ their own account) and WhatsApp.
// A rep: their own Instagram plus the salons assigned to them, never WhatsApp. Reps' inboxes stay private to them.
export function conversationScope(user: Viewer, channel?: string): Prisma.InstagramConversationWhereInput {
  if (!hasInstagramDesk(user)) return { channel: "instagram", OR: [{ ownerUserId: user.id }, { salon: { is: { assignedToId: user.id } } }] };
  if (channel === "whatsapp") return { channel: "whatsapp" };
  if (channel === "instagram") return deskInstagramScope(user);
  return { OR: [{ channel: "whatsapp" }, deskInstagramScope(user)] };
}

export function canAccessConversation(user: Viewer, conversation: ConversationAccess) {
  if (conversation.channel === "whatsapp") return hasInstagramDesk(user);
  if (conversation.ownerUserId === user.id) return true;
  if (hasInstagramDesk(user)) {
    const main = mainProviderKey();
    return !conversation.ownerUserId || (Boolean(main) && conversation.providerKey === main);
  }
  return Boolean(conversation.salon?.assignedToId) && conversation.salon?.assignedToId === user.id;
}
