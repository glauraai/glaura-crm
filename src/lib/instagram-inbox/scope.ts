import type { Prisma } from "@/generated/prisma/client";
import { hasInstagramDesk } from "@/lib/roles";

type Viewer = { id: string; role?: string | null };

// Managers/admins (and the Instagram-only login) see every account (optionally one channel); a rep sees their own Instagram plus the salons assigned to them, never WhatsApp.
export function conversationScope(user: Viewer, channel?: string): Prisma.InstagramConversationWhereInput {
  return hasInstagramDesk(user) ? (channel ? { channel } : {}) : { channel: "instagram", OR: [{ ownerUserId: user.id }, { salon: { is: { assignedToId: user.id } } }] };
}

export function canAccessConversation(user: Viewer, conversation: { ownerUserId?: string | null; channel?: string | null; salon?: { assignedToId?: string | null } | null }) {
  if (conversation.channel === "whatsapp") return hasInstagramDesk(user);
  return hasInstagramDesk(user) || conversation.ownerUserId === user.id
    || (Boolean(conversation.salon?.assignedToId) && conversation.salon?.assignedToId === user.id);
}
