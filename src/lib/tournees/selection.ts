import { prisma } from "@/lib/db";
import { isManagerOrAdmin, prospectScope } from "@/lib/access";
import { sortStopsByArea } from "./area";
import type { StopRefs } from "./refs";

export type StopDraft = { prospectId: string | null; salonId: string | null };

type Viewer = { id: string; role?: string | null };

// Prospects a rep may put in a tour: their own (prospectScope) or the shared
// pool they can see on /prospection (unassigned, still available).
function prospectAccess(user: Viewer) {
  if (isManagerOrAdmin(user)) return {};
  return { OR: [prospectScope(user), { status: "NOUVEAU" as const, assignedToId: null }] };
}

function salonAccess(user: Viewer) {
  return isManagerOrAdmin(user) ? {} : { assignedToId: user.id };
}

// Resolves refs to stops the user may access (inaccessible refs are silently
// dropped), ordered by area.
export async function resolveAccessibleStops(user: Viewer, refs: StopRefs): Promise<StopDraft[]> {
  const [prospects, salons] = await Promise.all([
    refs.prospectIds.length
      ? prisma.prospect.findMany({
          where: { AND: [{ id: { in: refs.prospectIds } }, prospectAccess(user)] },
          select: { id: true, name: true, address: true, postalCode: true },
        })
      : Promise.resolve([]),
    refs.salonIds.length
      ? prisma.salon.findMany({
          where: { AND: [{ id: { in: refs.salonIds } }, salonAccess(user)] },
          select: { id: true, name: true, address: true, arrondissement: true },
        })
      : Promise.resolve([]),
  ]);
  const items = [
    ...prospects.map((p) => ({ name: p.name, address: p.address, postalCode: p.postalCode, arrondissement: null, draft: { prospectId: p.id, salonId: null } })),
    ...salons.map((s) => ({ name: s.name, address: s.address, postalCode: null, arrondissement: s.arrondissement, draft: { prospectId: null, salonId: s.id } })),
  ];
  return sortStopsByArea(items).map((i) => i.draft);
}
