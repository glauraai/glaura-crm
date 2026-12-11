import { prospectAreaSearchClauses } from "@/lib/area-label";
import { prisma } from "@/lib/db";
import { startOfDay } from "@/lib/dailyPriority";
import { ZONES } from "@/lib/prospection/zones";
import { AI_OWNERSHIP_LABEL, AI_SPECIALTY_LABEL, BEAUTY_NAILS_SPECIALTIES } from "@/lib/prospection/ai-score";
import { isFitPriority } from "@/lib/gtm/fit-priority";
import { isTamTier } from "@/lib/prospection/tam-v5";

export type ZoneAvailability = {
  slug: string;
  label: string;
  dept: string;
  available: number; // NOUVEAU prospects ready for a tournée
};

// Per-zone count of prospects available for a tournée, in ZONES order.
export async function getZoneAvailability(): Promise<ZoneAvailability[]> {
  const grouped = await prisma.prospect.groupBy({
    by: ["zone"],
    where: { status: "NOUVEAU", zone: { not: null } },
    _count: { _all: true },
  });
  const countByZone = new Map(grouped.map((g) => [g.zone as string, g._count._all]));
  return ZONES.map((zone) => ({
    slug: zone.slug,
    label: zone.label,
    dept: zone.dept,
    available: countByZone.get(zone.slug) ?? 0,
  }));
}

export type IgCandidateJson = {
  username: string;
  fullName: string | null;
  followers: number | null;
  score: number;
  signals: string[];
};

export type TourneeProspect = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  metiers: string[];
  source: string;
  sourceUrl: string;
  rating: number | null;
  reviewCount: number;
  instagram: string | null;
  instagramFollowers: number | null;
  igStatus: string;
  igCandidates: unknown;
  tier: number;
  status: string;
  aiScore: number | null;
  aiSpecialty: string | null;
  aiOwnership: string | null;
  legalEntity: string | null;
  siren: string | null;
  siret: string | null;
  revenueEur: number | null;
  revenueYear: number | null;
  revenueStatus: string | null;
  filingUrl: string | null;
};

export type TourneeWithProspects = {
  id: string;
  date: Date;
  zone: string | null;
  assignedTo: { id: string; name: string | null; email: string | null } | null;
  prospects: TourneeProspect[];
};

// Today's tournées (all zones), most recent first, with their prospects.
export async function getTodaysTournees(today = new Date(), ownerId?: string): Promise<TourneeWithProspects[]> {
  const tournees = await prisma.tournee.findMany({
    where: { zone: { not: null }, ...(ownerId ? { assignedToId: ownerId } : {}), OR: [{ date: startOfDay(today) }, { prospects: { some: { status: "EN_TOURNEE", ...(ownerId ? { OR: [{ assignedToId: ownerId }, { assignedToId: null }] } : {}) } } }] },
    orderBy: { createdAt: "desc" },
    include: {
      assignedTo: { select: { id: true, name: true, email: true } },
      prospects: {
        where: ownerId ? { OR: [{ assignedToId: ownerId }, { assignedToId: null }] } : {},
        orderBy: [{ tier: "desc" }, { reviewCount: "desc" }],
        select: {
          id: true,
          name: true,
          address: true,
          city: true,
          postalCode: true,
          metiers: true,
          source: true,
          sourceUrl: true,
          rating: true,
          reviewCount: true,
          instagram: true,
          instagramFollowers: true,
          igStatus: true,
          igCandidates: true,
          tier: true,
          status: true,
          aiScore: true,
          aiSpecialty: true,
          aiOwnership: true,
          legalEntity: true,
          siren: true,
          siret: true,
          revenueEur: true,
          revenueYear: true,
          revenueStatus: true,
          filingUrl: true,
        },
      },
    },
  });
  return tournees;
}

export type ProspectionStats = {
  total: number;
  nouveau: number;
  enTournee: number;
  converti: number;
  dejaCrm: number;
};

export async function getProspectionStats(): Promise<ProspectionStats> {
  const grouped = await prisma.prospect.groupBy({ by: ["status"], _count: { _all: true } });
  const byStatus = new Map(grouped.map((g) => [g.status, g._count._all]));
  const total = grouped.reduce((sum, g) => sum + g._count._all, 0);
  return {
    total,
    nouveau: byStatus.get("NOUVEAU") ?? 0,
    enTournee: byStatus.get("EN_TOURNEE") ?? 0,
    converti: byStatus.get("CONVERTI") ?? 0,
    dejaCrm: byStatus.get("DEJA_CRM") ?? 0,
  };
}

export const PROSPECT_STATUS_LABEL: Record<string, string> = {
  NOUVEAU: "Disponible", EN_TOURNEE: "Attribué", CONVERTI: "Ajouté aux salons", ECARTE: "Écarté", DEJA_CRM: "Déjà dans le CRM",
};

export async function getProspectPool(user: { id: string; role?: string }, filters: Record<string, string | undefined>) {
  const { prospectScope } = await import("@/lib/access");
  const { isManagerOrAdmin } = await import("@/lib/roles");
  const canFilterOwner = isManagerOrAdmin(user);
  const validStatuses = Object.keys(PROSPECT_STATUS_LABEL);
  const page = Math.max(1, Math.min(100000, Number.parseInt(filters.page ?? "", 10) || 1));
  const accountKey = filters.account?.trim();
  const showAllSites = filters.view === "all" || Boolean(accountKey);
  const where: import("@/generated/prisma/client").Prisma.ProspectWhereInput = {
    AND: [
      prospectScope(user),
      ...(filters.owner && filters.owner !== "none" && canFilterOwner ? [{ OR: [{ assignedToId: filters.owner }, { assignedToId: null, tournee: { assignedToId: filters.owner } }] }] : []),
      ...(!showAllSites ? [{ OR: [{ isAccountHead: true }, { accountKey: null }] }] : []),
    ],
    ...(accountKey ? { accountKey } : {}),
    ...(filters.tam === "S_A" ? { tamTier: { in: ["S", "S_A_SOURCER", "A"] } } : filters.tam && isTamTier(filters.tam) ? { tamTier: filters.tam } : {}),
    ...(filters.status && validStatuses.includes(filters.status) ? { status: filters.status as import("@/generated/prisma/enums").ProspectStatus } : {}),
    ...(filters.zone ? { zone: filters.zone } : {}),
    ...(filters.platform === "both" ? { treatwellUrl: { not: null }, planityUrl: { not: null }, dualPlatformCheckedAt: { not: null } } : {}),
    ...(filters.platform === "treatwell" ? { treatwellUrl: { not: null } } : {}),
    ...(filters.platform === "planity" ? { planityUrl: { not: null } } : {}),
    ...(filters.ig === "pending" ? { igStatus: "A_VALIDER" } : {}),
    ...(filters.ig === "missing" ? { instagram: null } : {}),
    ...(filters.owner === "none" && canFilterOwner ? { assignedToId: null, tourneeId: null } : {}),
    ...(filters.specialty === "beauty_nails" ? { aiSpecialty: { in: [...BEAUTY_NAILS_SPECIALTIES] } } : filters.specialty && filters.specialty in AI_SPECIALTY_LABEL ? { aiSpecialty: filters.specialty } : {}),
    ...(filters.ownership && filters.ownership in AI_OWNERSHIP_LABEL ? { aiOwnership: filters.ownership } : {}),
    ...(filters.company === "VERIFIED" ? { companyMatchStatus: "VERIFIED" } : filters.company === "PUBLISHED" ? { revenueStatus: "PUBLISHED" } : {}),
    ...(filters.gtm && isFitPriority(filters.gtm) ? { gtmPriority: filters.gtm } : {}),
    ...(filters.q?.trim() ? { OR: [...["name", "accountName", "accountKey", "city", "address", "instagram", "legalEntity", "siren", "phone", "email", "contactName"].map(key => ({ [key]: { contains: filters.q!.trim().slice(0, 200), mode: "insensitive" } })), ...prospectAreaSearchClauses(filters.q)] } : {}),
  };
  const orderBy: import("@/generated/prisma/client").Prisma.ProspectOrderByWithRelationInput[] =
    filters.sort === "ai_score"
      ? [{ aiScore: { sort: "desc", nulls: "last" } }, { gtmScore: { sort: "desc", nulls: "last" } }, { reviewCount: "desc" }, { id: "asc" }]
      : filters.sort === "revenue"
        ? [{ revenueEur: { sort: "desc", nulls: "last" } }, { gtmScore: { sort: "desc", nulls: "last" } }, { id: "asc" }]
        : filters.sort === "gtm"
          ? [{ gtmScore: { sort: "desc", nulls: "last" } }, { aiScore: { sort: "desc", nulls: "last" } }, { tier: "desc" }, { updatedAt: "desc" }, { id: "asc" }]
          : filters.sort === "mrr"
            ? [{ tamMrrEur: { sort: "desc", nulls: "last" } }, { tamPriority: { sort: "desc", nulls: "last" } }, { id: "asc" }]
            : [{ tamPriority: { sort: "desc", nulls: "last" } }, { tamFitScore: { sort: "desc", nulls: "last" } }, { gtmScore: { sort: "desc", nulls: "last" } }, { aiScore: { sort: "desc", nulls: "last" } }, { tier: "desc" }, { id: "asc" }];
  const [total, available, assigned, rows] = await Promise.all([
    prisma.prospect.count({ where }),
    prisma.prospect.count({ where: { ...prospectScope(user), status: "NOUVEAU" } }),
    prisma.prospect.count({ where: { ...prospectScope(user), status: "EN_TOURNEE" } }),
    prisma.prospect.findMany({ where, orderBy, skip: (page - 1) * 50, take: 50,
      include: { assignedTo: { select: { id: true, name: true, email: true } }, tournee: { select: { assignedTo: { select: { id: true, name: true, email: true } } } }, _count: { select: { tasks: { where: { doneAt: null } } } } },
    }),
  ]);
  return { total, available, assigned, rows, page, pages: Math.max(1, Math.ceil(total / 50)) };
}
