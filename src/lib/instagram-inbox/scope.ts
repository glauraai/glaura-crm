import type { Prisma } from "@/generated/prisma/client";
import { isManagerOrAdmin } from "@/lib/roles";

type Viewer = { id: string; role?: string | null };

// Managers/admins see every account; a rep sees their own Instagram plus the salons assigned to them.
export function conversationScope(user: Viewer): Prisma.InstagramConversationWhereInput {
  return isManagerOrAdmin(user) ? {} : { OR: [{ ownerUserId: user.id }, { salon: { is: { assignedToId: user.id } } }] };
}

export function canAccessConversation(user: Viewer, conversation: { ownerUserId?: string | null; salon?: { assignedToId?: string | null } | null }) {
  return isManagerOrAdmin(user) || conversation.ownerUserId === user.id
    || (Boolean(conversation.salon?.assignedToId) && conversation.salon?.assignedToId === user.id);
}
