import { prisma } from "@/lib/db";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { convertProspectInTx } from "@/lib/prospection/convert";
import { uniqueSalonSlug } from "@/lib/slugs";

/**
 * Every commenter who fires a trigger becomes a lead in the salons table, keyed by
 * Instagram handle: an existing salon wins, then a prospect from the prospection pool
 * (converted, so the salon keeps its address/phone/booking page), else a minimal salon
 * the team completes later. Returns the salon id, or null when the handle is unusable.
 */
export async function ensureCommenterSalon(username: string | null | undefined, ownerId: string | null): Promise<string | null> {
  const handle = normalizeInstagramHandle(username);
  if (!handle) return null;
  const existing = await prisma.salon.findFirst({ where: { instagram: handle, archivedAt: null }, select: { id: true } });
  if (existing) return existing.id;
  const prospect = await prisma.prospect.findFirst({ where: { instagram: handle }, include: { tournee: true } });
  if (prospect?.salonId) return prospect.salonId;
  if (prospect && ownerId) {
    const converted = await prisma.$transaction(tx => convertProspectInTx(tx, prospect, ownerId));
    if (converted) return converted;
  }
  const name = `@${handle}`;
  const salon = await prisma.salon.create({
    data: { name, slug: await uniqueSalonSlug(name), instagram: handle, source: "MANUAL", sourceLabel: "Instagram — commentaire", assignedToId: ownerId },
  });
  return salon.id;
}

/** Attaches the DM conversation to the commenter's salon, unless someone already linked it. */
export async function linkConversationSalon(conversationId: string, username: string | null | undefined, ownerId: string | null) {
  const salonId = await ensureCommenterSalon(username, ownerId);
  if (salonId) await prisma.instagramConversation.updateMany({ where: { id: conversationId, salonId: null }, data: { salonId } });
}
