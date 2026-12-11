import { prisma } from "@/lib/db";
import { isManagerOrAdmin } from "@/lib/access";
import { postalFromArrondissement } from "@/lib/prospection/match";
import { stopPostcode } from "./area";
import type { ProgressStop } from "./outcomes";

type Viewer = { id: string; role?: string | null };
const ownerSelect = { select: { id: true, name: true, email: true } } as const;

export type TourListItem = {
  id: string;
  name: string | null;
  date: Date;
  assignedTo: { id: string; name: string | null; email: string | null } | null;
  stops: ProgressStop[];
};

// Rep-built tours (no zone) that have stops, newest first. Managers see all
// (optionally filtered by rep); reps only their own.
export async function listTours(user: Viewer, repId?: string): Promise<TourListItem[]> {
  const owner = isManagerOrAdmin(user) ? (repId ? { assignedToId: repId } : {}) : { assignedToId: user.id };
  return prisma.tournee.findMany({
    where: { zone: null, stops: { some: {} }, ...owner },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 100,
    select: { id: true, name: true, date: true, assignedTo: ownerSelect, stops: { select: { status: true, outcome: true } } },
  });
}

// The user's tours that still have something to do (for "add to an existing tour").
export async function getOpenTours(userId: string) {
  return prisma.tournee.findMany({
    where: { zone: null, assignedToId: userId, stops: { some: { status: "A_FAIRE" } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 20,
    select: { id: true, name: true, date: true },
  });
}

export type TourStopView = {
  id: string;
  position: number;
  status: "A_FAIRE" | "FAIT" | "PASSE";
  channel: string | null;
  outcome: string | null;
  note: string | null;
  doneAt: Date | null;
  kind: "salon" | "prospect";
  name: string;
  address: string | null;
  postalCode: string | null;
  phone: string | null;
  instagram: string | null;
  href: string | null;
  external: boolean;
};

export async function getTour(user: Viewer, id: string) {
  const tour = await prisma.tournee.findUnique({
    where: { id },
    select: {
      id: true, name: true, date: true, zone: true, assignedToId: true, assignedTo: ownerSelect,
      stops: {
        orderBy: { position: "asc" },
        select: {
          id: true, position: true, status: true, channel: true, outcome: true, note: true, doneAt: true,
          prospect: { select: { name: true, address: true, postalCode: true, phone: true, instagram: true, sourceUrl: true } },
          salon: { select: { id: true, name: true, address: true, arrondissement: true, phone: true, instagram: true } },
        },
      },
    },
  });
  if (!tour || tour.zone !== null) return null;
  if (!isManagerOrAdmin(user) && tour.assignedToId !== user.id) return null;
  const stops: TourStopView[] = tour.stops.map((s) => {
    const base = { id: s.id, position: s.position, status: s.status, channel: s.channel, outcome: s.outcome, note: s.note, doneAt: s.doneAt };
    if (s.salon) {
      const postalCode = postalFromArrondissement(s.salon.arrondissement) ?? stopPostcode({ name: s.salon.name, address: s.salon.address });
      return { ...base, kind: "salon" as const, name: s.salon.name, address: s.salon.address, postalCode, phone: s.salon.phone, instagram: s.salon.instagram, href: `/salons/${s.salon.id}`, external: false };
    }
    const p = s.prospect;
    return { ...base, kind: "prospect" as const, name: p?.name ?? "Prospect supprimé", address: p?.address ?? null, postalCode: p?.postalCode ?? null, phone: p?.phone ?? null, instagram: p?.instagram ?? null, href: p?.sourceUrl ?? null, external: true };
  });
  return { id: tour.id, name: tour.name, date: tour.date, assignedTo: tour.assignedTo, stops };
}
