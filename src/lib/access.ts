import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { INSTAGRAM_ONLY_HOME, hasInstagramDesk, isAdmin, isInstagramOnly, isManagerOrAdmin } from "@/lib/roles";

export { hasInstagramDesk, isAdmin, isInstagramOnly, isManager, isManagerOrAdmin, roleLabel, roleWorkspaceLabel } from "@/lib/roles";

/** Any signed-in member, including the Instagram-only login. Use only for Instagram-section code. */
export async function requireInboxMember() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user;
}

/** A full CRM member. The Instagram-only login is sent back to its inbox (pages) or refused (actions). */
export async function requireMember() {
  const user = await requireInboxMember();
  if (isInstagramOnly(user)) redirect(INSTAGRAM_ONLY_HOME);
  return user;
}

/** Strictly ADMIN (team access, role changes, onboarding ops, destructive deletes, commission payouts). */
export async function requireAdmin() {
  const user = await requireMember();
  if (!isAdmin(user)) throw new Error("Accès réservé à l’administration.");
  return user;
}

/** MANAGER (Head of Sales) or ADMIN — full team sales-ops scope. */
export async function requireManager() {
  const user = await requireMember();
  if (!isManagerOrAdmin(user)) throw new Error("Accès réservé au management commercial.");
  return user;
}

// Managers (Fodé), Administrators and the Instagram-only login can access the full Instagram inbox & automations.
export function canAccessInstagram(user: { role?: string | null; email?: string | null }) {
  return hasInstagramDesk(user);
}

// Commercials can view and reply to Instagram conversations strictly on Salons assigned to them.
export function canAccessSalonInstagram(
  user: { id: string; role?: string | null },
  salon: { assignedToId?: string | null },
) {
  return isManagerOrAdmin(user) || (Boolean(salon.assignedToId) && salon.assignedToId === user.id);
}

export async function requireInstagramAdmin() {
  const user = await requireInboxMember();
  if (!hasInstagramDesk(user)) throw new Error("Accès réservé au management commercial.");
  return user;
}

/** /outbound (assisted IG DM queue): managers, plus reps granted `outboundAccess` from Équipe et accès. */
export function canAccessOutbound(user: { role?: string | null; outboundAccess?: boolean }) {
  return hasInstagramDesk(user) || user.outboundAccess === true;
}

export async function requireOutboundAccess() {
  const user = await requireInboxMember();
  if (!canAccessOutbound(user)) throw new Error("Accès Outbound Insta non autorisé.");
  return user;
}

export function prospectScope(user: { id: string; role?: string | null }) {
  return isManagerOrAdmin(user) ? {} : {
    OR: [
      { assignedToId: user.id },
      { assignedToId: null, tournee: { assignedToId: user.id } },
    ],
  };
}
