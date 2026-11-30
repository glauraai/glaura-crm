import type { SalonStatus } from "@/generated/prisma/enums";

export const RECENT_SALONS_LIMIT = 5;

export type RecentSalonRow = {
  viewedAt: Date;
  salon: {
    id: string;
    name: string;
    status: SalonStatus;
    archivedAt: Date | null;
    assignedTo: { name: string | null; email: string | null } | null;
  };
};

export type RecentSalonItem = {
  id: string;
  name: string;
  status: SalonStatus;
  ownerName: string;
  viewedAt: Date;
};

export function buildRecentSalonItems(rows: RecentSalonRow[]): RecentSalonItem[] {
  return rows
    .filter((r) => !r.salon.archivedAt)
    .slice(0, RECENT_SALONS_LIMIT)
    .map((r) => ({
      id: r.salon.id,
      name: r.salon.name,
      status: r.salon.status,
      ownerName: r.salon.assignedTo?.name ?? r.salon.assignedTo?.email ?? "Non attribué",
      viewedAt: r.viewedAt,
    }));
}

export function shouldShowRecentStrip(itemCount: number, q: string | undefined): boolean {
  return itemCount > 0 && !q?.trim();
}

/** Admin "Voir en tant que" sessions are read-only: they must not pollute the target's history. */
export function shouldRecordView(session: { impersonator?: unknown } | null | undefined): boolean {
  return Boolean(session) && !session?.impersonator;
}
