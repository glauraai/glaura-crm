import { prisma } from "@/lib/db";
import { CLAIMABLE_PRIORITIES, compareByFit } from "@/lib/gtm/fit-priority";
import {
  DAILY_NEW_CONTACT_QUOTA,
  FOCUS_LIST_CAP,
  WARM_NEXT_STEP_MAX_DAYS,
} from "./config";
import { CLOSED_SALON_STATUSES, isWarmSalon } from "./warm";

const DAY_MS = 86_400_000;
const EXCLUDED_PRIORITIES = ["CHAINE", "HORS_CIBLE", "EXCLU"];

export type FocusSalon = {
  id: string;
  name: string;
  status: string;
  priorityLabel: string | null;
  gtmScore: number | null;
  gtmPriority: string | null;
  gtmAngle: string | null;
  nextActionAt: Date | null;
  lastContactedAt: Date | null;
  appointmentAt: Date | null;
  phone: string | null;
  instagram: string | null;
  arrondissement: string | null;
  opportunities: Array<{ stage: string }>;
};

export type FocusItem = FocusSalon & {
  needsNextStep: boolean;
  overdue: boolean;
  untouched: boolean;
};

export type FocusList = {
  active: FocusItem[];
  waiting: FocusSalon[];
  coldQueue: FocusSalon[];
};

function flag(salon: FocusSalon, now: Date): FocusItem {
  const next = salon.nextActionAt;
  return {
    ...salon,
    needsNextStep: !next || next.getTime() - now.getTime() > WARM_NEXT_STEP_MAX_DAYS * DAY_MS,
    overdue: !!next && next.getTime() < now.getTime(),
    untouched: !salon.lastContactedAt,
  };
}

export function buildFocusList(salons: readonly FocusSalon[], now: Date): FocusList {
  const eligible = salons.filter((s) => !EXCLUDED_PRIORITIES.includes(s.gtmPriority ?? ""));
  const warm = eligible.filter((s) => isWarmSalon(s)).sort(compareByFit);
  const cold = eligible
    .filter((s) => s.status === "A_VISITER" && !isWarmSalon(s) && (s.gtmPriority === "A" || s.gtmPriority === "B"))
    .sort(compareByFit);
  return {
    active: warm.slice(0, FOCUS_LIST_CAP).map((s) => flag(s, now)),
    waiting: warm.slice(FOCUS_LIST_CAP),
    coldQueue: cold.slice(0, DAILY_NEW_CONTACT_QUOTA),
  };
}

export async function getFocusListForUser(userId: string, now = new Date()): Promise<FocusList> {
  const salons = await prisma.salon.findMany({
    where: { assignedToId: userId, archivedAt: null, status: { notIn: [...CLOSED_SALON_STATUSES] } },
    select: {
      id: true, name: true, status: true, priorityLabel: true, gtmScore: true, gtmPriority: true,
      gtmAngle: true, nextActionAt: true, lastContactedAt: true, appointmentAt: true,
      phone: true, instagram: true, arrondissement: true,
      opportunities: { select: { stage: true } },
    },
  });
  return buildFocusList(salons, now);
}

export type ClaimableProspect = {
  id: string;
  name: string;
  city: string | null;
  postalCode: string | null;
  gtmScore: number | null;
  gtmPriority: string | null;
  gtmAngle: string | null;
};

export async function getClaimablePoolTop(limit: number): Promise<ClaimableProspect[]> {
  return prisma.prospect.findMany({
    where: { assignedToId: null, status: "NOUVEAU", gtmPriority: { in: [...CLAIMABLE_PRIORITIES] } },
    orderBy: [{ gtmScore: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: limit,
    select: { id: true, name: true, city: true, postalCode: true, gtmScore: true, gtmPriority: true, gtmAngle: true },
  });
}
