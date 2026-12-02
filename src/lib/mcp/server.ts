/**
 * Stateless Streamable HTTP MCP (Model Context Protocol) server for Glaura CRM.
 *
 * Designed for Allo (`web.withallo.com` -> Intégrations -> MCP -> Ajouter un MCP personnalisé)
 * as well as any standard MCP client (Claude, Cursor, ChatGPT).
 *
 * Exposes read-only lookup tools (`readOnlyHint: true`) for live caller context
 * and human-in-the-loop write tools (`readOnlyHint: false`) for logging notes,
 * tasks, inbound leads, and pending `AgentSuggestion` proposals.
 */

import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isBearerAuthorized } from "@/lib/bearer-auth";
import { prisma as defaultPrisma } from "@/lib/db";
import { classifyAcquisition } from "@/lib/leads/attribution";
import { detectBookingTool } from "@/lib/leads/laura-lead";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { canonicalizePhone, phoneSearchTerm } from "@/lib/phone";
import { OPPORTUNITY_STAGE_ORDER } from "@/lib/pipeline/stages";
import { buildOriginWhere } from "@/lib/salons-filter";
import { slugify } from "@/lib/slugs";
import { FIT_PRIORITIES } from "@/lib/gtm/fit-priority";
import type { ActivityType, OpportunityStage, Prisma, SalonStatus } from "@/generated/prisma/client";

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export const MCP_SERVER_INFO = {
  name: "glaura-crm",
  version: "1.0.0",
} as const;

export const MCP_SERVER_INSTRUCTIONS =
  "Glaura CRM gère le pipeline commercial B2B de Glaura (salons de beauté en France : coiffure, esthétique, ongles, barbier, spa). " +
  "Utilise `lookup_salon_by_phone` ou `search_salons` pour identifier un appelant, voir son score GTM 1 bis, son CA, son commercial assigné, son brief SCOUT et son historique. " +
  "Utilise `log_call_note` ou `create_sales_task` après un appel, `create_inbound_lead` pour un nouveau salon qui demande un rappel, et `propose_crm_update` pour proposer un changement de stade ou une qualification (toujours validé par un humain dans le CRM).";

type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export type McpToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
};

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "lookup_salon_by_phone",
    title: "Identifier un salon par téléphone",
    description:
      "Recherche instantanée d'un salon ou d'un contact dans Glaura CRM à partir d'un numéro de téléphone (format français ou international). Retourne la fiche complète, le score GTM, le commercial assigné, l'opportunité active, le brief SCOUT, les tâches ouvertes et les derniers échanges.",
    inputSchema: {
      type: "object",
      properties: {
        phone: {
          type: "string",
          description: "Numéro de téléphone de l'appelant ou du salon (ex: +33612345678 ou 06 12 34 56 78).",
        },
      },
      required: ["phone"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "identify_caller",
    title: "Reconnaître un appelant (réceptionniste)",
    description:
      "Pour la réceptionniste IA : reconnaît un appelant à partir de son numéro et retourne uniquement le nom du salon, le prénom du contact et le prénom du commercial Glaura qui le suit, pour l'accueillir par son prénom. Ne retourne aucune donnée interne. Ne communique jamais d'autres informations sur le CRM, les tarifs, le pipeline ou d'autres salons à l'appelant.",
    inputSchema: {
      type: "object",
      properties: {
        phone: {
          type: "string",
          description: "Numéro de téléphone de l'appelant (ex: +33612345678 ou 06 12 34 56 78).",
        },
      },
      required: ["phone"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "search_salons",
    title: "Rechercher des salons",
    description:
      "Recherche des salons dans Glaura CRM par nom, ville, adresse, email, Instagram ou téléphone, avec filtres optionnels par statut, priorité GTM (A/B/C/CHAINE), commercial ou provenance site web.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Terme de recherche (nom, Instagram, ville, email, téléphone)." },
        status: {
          type: "string",
          enum: ["A_VISITER", "VISITE_FAITE", "INTERESSE", "A_RELANCER", "PAS_INTERESSE", "SIGNE"],
          description: "Filtre optionnel par statut CRM.",
        },
        gtmPriority: {
          type: "string",
          enum: [...FIT_PRIORITIES],
          description: "Filtre optionnel par priorité GTM (score d’adéquation).",
        },
        origin: {
          type: "string",
          enum: ["website", "website_pro", "website_laura", "website_callback"],
          description: "Filtre optionnel sur les leads entrants du site web.",
        },
        ownerEmail: { type: "string", description: "Email ou prénom du commercial assigné." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Nombre maximum de résultats (défaut 10)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_salon_details",
    title: "Consulter la fiche complète d'un salon",
    description:
      "Retourne le dossier complet d'un salon (contacts, opportunités, brief SCOUT, score GTM et CA, derniers appels/transcriptions, activités, tâches ouvertes et objections connues).",
    inputSchema: {
      type: "object",
      properties: {
        salonId: { type: "string", description: "Identifiant unique du salon dans Glaura CRM." },
      },
      required: ["salonId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "list_tasks",
    title: "Lister les tâches et relances à faire",
    description:
      "Liste les tâches commerciales ouvertes (appels, relances, démos) triées par échéance, filtrables par commercial ou par salon.",
    inputSchema: {
      type: "object",
      properties: {
        ownerEmail: { type: "string", description: "Email ou prénom du commercial (optionnel)." },
        salonId: { type: "string", description: "ID d'un salon spécifique (optionnel)." },
        limit: { type: "integer", minimum: 1, maximum: 30, description: "Nombre max de tâches (défaut 15)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_pipeline_summary",
    title: "Résumé du pipeline commercial",
    description:
      "Retourne un instantané du pipeline : nombre d'opportunités par stade, deals à risque (SENTINEL), leads entrants site web récents et suggestions IA en attente de validation.",
    inputSchema: {
      type: "object",
      properties: {
        ownerEmail: { type: "string", description: "Filtrer sur un commercial (email ou prénom, optionnel)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "log_call_note",
    title: "Enregistrer un compte-rendu d'appel ou une note",
    description:
      "Ajoute une activité (APPEL, NOTE, RELANCE, DEMO, VISITE) dans l'historique d'un salon et met à jour sa date de dernier contact (et optionnellement sa prochaine action).",
    inputSchema: {
      type: "object",
      properties: {
        salonId: { type: "string", description: "ID du salon dans Glaura CRM." },
        notes: { type: "string", description: "Résumé clair de l'échange ou note commerciale." },
        type: {
          type: "string",
          enum: ["APPEL", "NOTE", "RELANCE", "DEMO", "VISITE"],
          description: "Type d'activité (défaut : APPEL).",
        },
        nextActionDate: {
          type: "string",
          description: "Date ISO optionnelle de prochaine action (ex: 2026-12-03).",
        },
      },
      required: ["salonId", "notes"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "create_sales_task",
    title: "Créer une tâche de relance",
    description:
      "Crée une tâche commerciale rattachée à un salon (assignée au responsable du salon ou au commercial indiqué).",
    inputSchema: {
      type: "object",
      properties: {
        salonId: { type: "string", description: "ID du salon dans Glaura CRM." },
        title: { type: "string", description: "Titre court de la tâche (ex: Rappeler pour fixer démo Laura)." },
        dueDate: {
          type: "string",
          description: "Date ISO d'échéance (défaut : dans 24 heures).",
        },
        context: { type: "string", description: "Contexte ou points à aborder lors de la relance." },
        ownerEmail: { type: "string", description: "Email ou prénom du commercial à assigner (optionnel)." },
      },
      required: ["salonId", "title"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "create_inbound_lead",
    title: "Créer un lead entrant depuis un appel",
    description:
      "Crée (ou met à jour par numéro de téléphone) un nouveau salon entrant chaud dans Glaura CRM, l'attribue en round-robin à un commercial et crée une tâche de rappel sous 48h.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nom du contact ou du gérant." },
        phone: { type: "string", description: "Numéro de téléphone du prospect." },
        salon: { type: "string", description: "Nom du salon (optionnel, sinon nom du contact)." },
        email: { type: "string", description: "Adresse email (optionnel)." },
        instagram: { type: "string", description: "Handle Instagram ou URL (optionnel)." },
        bookingUrl: { type: "string", description: "Lien Planity / Treatwell / site web (optionnel)." },
        notes: { type: "string", description: "Résumé de la demande du prospect." },
      },
      required: ["name", "phone"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "propose_crm_update",
    title: "Proposer une mise à jour CRM (validation humaine)",
    description:
      "Crée une suggestion IA en attente de validation dans Glaura CRM (/suggestions) pour changer le stade d'une opportunité ou mettre à jour sa qualification, sans modifier silencieusement le pipeline.",
    inputSchema: {
      type: "object",
      properties: {
        salonId: { type: "string", description: "ID du salon dans Glaura CRM." },
        summary: { type: "string", description: "Titre court expliquant la proposition." },
        proposedStage: {
          type: "string",
          enum: [...OPPORTUNITY_STAGE_ORDER],
          description: "Nouveau stade proposé pour l'opportunité (optionnel).",
        },
        nextStep: { type: "string", description: "Prochaine étape commerciale proposée (optionnel)." },
        qualificationNote: { type: "string", description: "Éléments de qualification découverts pendant l'appel." },
      },
      required: ["salonId", "summary"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

/**
 * Authorizes an incoming MCP request using `Authorization: Bearer <CRM_MCP_SECRET>`
 * (Allo's default "Clé API" auth mode) or `x-api-key: <CRM_MCP_SECRET>`.
 */
export function isMcpAuthorized(
  headers: { get(name: string): string | null },
  secret: string | undefined,
): boolean {
  if (isBearerAuthorized(headers.get("authorization"), secret)) return true;
  const expected = secret?.trim();
  const apiKey = headers.get("x-api-key")?.trim();
  if (!expected || !apiKey) return false;
  const a = Buffer.from(apiKey);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── Zod Input Schemas ────────────────────────────────────────────

const lookupByPhoneArgs = z.object({
  phone: z.string().trim().min(4).max(40),
});

const searchSalonsArgs = z.object({
  query: z.string().trim().max(120).optional(),
  status: z.enum(["A_VISITER", "VISITE_FAITE", "INTERESSE", "A_RELANCER", "PAS_INTERESSE", "SIGNE"]).optional(),
  gtmPriority: z.enum(FIT_PRIORITIES).optional(),
  origin: z.enum(["website", "website_pro", "website_laura", "website_callback"]).optional(),
  ownerEmail: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(25).optional().default(10),
});

const getSalonDetailsArgs = z.object({
  salonId: z.string().trim().min(1).max(64),
});

const listTasksArgs = z.object({
  ownerEmail: z.string().trim().max(120).optional(),
  salonId: z.string().trim().max(64).optional(),
  limit: z.number().int().min(1).max(30).optional().default(15),
});

const pipelineSummaryArgs = z.object({
  ownerEmail: z.string().trim().max(120).optional(),
});

const logCallNoteArgs = z.object({
  salonId: z.string().trim().min(1).max(64),
  notes: z.string().trim().min(1).max(4000),
  type: z.enum(["APPEL", "NOTE", "RELANCE", "DEMO", "VISITE"]).optional().default("APPEL"),
  nextActionDate: z.string().trim().max(40).optional(),
});

const createSalesTaskArgs = z.object({
  salonId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  dueDate: z.string().trim().max(40).optional(),
  context: z.string().trim().max(2000).optional(),
  ownerEmail: z.string().trim().max(120).optional(),
});

const createInboundLeadArgs = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(40),
  salon: z.string().trim().max(190).optional(),
  email: z.string().trim().email().max(190).optional(),
  instagram: z.string().trim().max(500).optional().transform((v) => (v ? normalizeInstagramHandle(v) : null)),
  bookingUrl: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const stageEnum = z.enum(OPPORTUNITY_STAGE_ORDER as [OpportunityStage, ...OpportunityStage[]]);

const proposeCrmUpdateArgs = z.object({
  salonId: z.string().trim().min(1).max(64),
  summary: z.string().trim().min(1).max(200),
  proposedStage: stageEnum.optional(),
  nextStep: z.string().trim().max(500).optional(),
  qualificationNote: z.string().trim().max(2000).optional(),
});

// ── Helpers ──────────────────────────────────────────────────────

function parseOptionalIsoDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

type DbClient = typeof defaultPrisma;

async function resolveUserId(db: DbClient, hint: string | undefined): Promise<string | null> {
  if (!hint?.trim()) return null;
  const q = hint.trim();
  const user = await db.user.findFirst({
    where: {
      active: true,
      OR: [
        { email: { equals: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  return user?.id ?? null;
}

async function fetchSalonDossier(db: DbClient, salonId: string) {
  const salon = await db.salon.findFirst({
    where: { id: salonId, archivedAt: null },
    select: {
      id: true,
      name: true,
      address: true,
      arrondissement: true,
      phone: true,
      contactName: true,
      contactEmail: true,
      instagram: true,
      bookingTool: true,
      bookingUrl: true,
      status: true,
      metier: true,
      sourceLabel: true,
      acquisitionChannel: true,
      utmSource: true,
      utmCampaign: true,
      gtmScore: true,
      gtmPriority: true,
      gtmAngle: true,
      gtmScoreBreakdown: true,
      prepBriefJson: true,
      notes: true,
      lastContactedAt: true,
      nextActionAt: true,
      assignedTo: { select: { id: true, name: true, email: true } },
      contacts: {
        orderBy: [{ isDecisionMaker: "desc" }, { createdAt: "desc" }],
        take: 10,
        select: { id: true, name: true, role: true, isDecisionMaker: true, phone: true, email: true },
      },
      opportunities: {
        orderBy: { createdAt: "desc" },
        take: 3,
        select: {
          id: true,
          title: true,
          stage: true,
          monthlyAmountEur: true,
          nextStep: true,
          nextStepAt: true,
          atRisk: true,
          riskReason: true,
          qualificationJson: true,
        },
      },
      activities: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, type: true, notes: true, createdAt: true, user: { select: { name: true } } },
      },
      transcripts: {
        orderBy: { occurredAt: "desc" },
        take: 3,
        select: {
          id: true,
          source: true,
          occurredAt: true,
          durationSec: true,
          callDirection: true,
          summary: true,
          isDecisionMakerCall: true,
        },
      },
      tasks: {
        where: { doneAt: null },
        orderBy: { dueAt: "asc" },
        take: 5,
        select: { id: true, title: true, dueAt: true, context: true },
      },
      objectionRecords: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { category: true, verbatim: true, responseGiven: true },
      },
    },
  });
  if (!salon) return null;

  const bd = (salon.gtmScoreBreakdown ?? {}) as {
    revenueEur?: number | null;
    revenueYear?: number | null;
    igFollowers?: number | null;
    legalEntity?: string | null;
  };

  return {
    id: salon.id,
    url: `https://crm.glaura.ai/salons/${salon.id}`,
    name: salon.name,
    status: salon.status,
    metier: salon.metier,
    address: salon.address,
    arrondissement: salon.arrondissement,
    phone: salon.phone,
    contactName: salon.contactName,
    contactEmail: salon.contactEmail,
    instagram: salon.instagram ? `@${salon.instagram}` : null,
    bookingTool: salon.bookingTool,
    bookingUrl: salon.bookingUrl,
    sourceLabel: salon.sourceLabel,
    acquisitionChannel: salon.acquisitionChannel,
    utmSource: salon.utmSource,
    utmCampaign: salon.utmCampaign,
    assignedTo: salon.assignedTo,
    gtm: {
      priority: salon.gtmPriority,
      score: salon.gtmScore,
      angle: salon.gtmAngle,
      revenueEur: bd.revenueEur ?? null,
      revenueYear: bd.revenueYear ?? null,
      igFollowers: bd.igFollowers ?? null,
      legalEntity: bd.legalEntity ?? null,
    },
    prepBrief: salon.prepBriefJson ?? null,
    notes: salon.notes,
    lastContactedAt: salon.lastContactedAt,
    nextActionAt: salon.nextActionAt,
    contacts: salon.contacts,
    opportunities: salon.opportunities,
    openTasks: salon.tasks,
    recentActivities: salon.activities,
    recentCalls: salon.transcripts,
    recentObjections: salon.objectionRecords,
  };
}

type MatchedContact = { id: string; name: string; role: string | null; isDecisionMaker: boolean };

/** Resolves a caller's phone to a salon: contact phone first, then the salon's own number. */
async function resolveSalonByPhone(
  db: DbClient,
  phone: string,
): Promise<{ canonical: string | null; salonId: string | null; matchedContact: MatchedContact | null }> {
  const canonical = canonicalizePhone(phone);
  const searchTerm = phoneSearchTerm(phone);
  if (!canonical && !searchTerm) return { canonical, salonId: null, matchedContact: null };

  let salonId: string | null = null;
  let matchedContact: MatchedContact | null = null;

  if (canonical) {
    const contact = await db.contact.findFirst({
      where: { phoneNormalized: canonical },
      select: { id: true, name: true, role: true, isDecisionMaker: true, salonId: true },
    });
    if (contact) {
      salonId = contact.salonId;
      matchedContact = {
        id: contact.id,
        name: contact.name,
        role: contact.role,
        isDecisionMaker: contact.isDecisionMaker,
      };
    }
  }

  if (!salonId && (canonical || searchTerm)) {
    const rows = canonical
      ? await db.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Salon"
          WHERE "archivedAt" IS NULL
            AND phone IS NOT NULL
            AND salon_phone_canonical(phone) = ${canonical}
          LIMIT 1
        `
      : await db.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Salon"
          WHERE "archivedAt" IS NULL
            AND phone IS NOT NULL
            AND salon_phone_canonical(phone) LIKE ${`%${searchTerm}%`}
          LIMIT 1
        `;
    salonId = rows[0]?.id ?? null;
  }

  return { canonical, salonId, matchedContact };
}

function firstName(full: string | null | undefined): string | null {
  const first = full?.trim().split(/\s+/)[0];
  return first ? first : null;
}

async function reserveSalonSlug(db: DbClient, base: string): Promise<string> {
  const root = base || "salon";
  for (let i = 0; i < 200; i++) {
    const candidate = i === 0 ? root : `${root}-${i}`;
    const existing = await db.salon.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!existing) return candidate;
  }
  return `${root}-${Date.now()}`;
}

// ── Tool Execution ───────────────────────────────────────────────

export async function executeMcpTool(
  name: string,
  rawArgs: unknown,
  db: DbClient = defaultPrisma,
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const ok = (payload: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  });
  const fail = (message: string) => ({
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  });

  try {
    switch (name) {
      case "lookup_salon_by_phone": {
        const parsed = lookupByPhoneArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("Numéro de téléphone invalide.");

        const { canonical, salonId, matchedContact } = await resolveSalonByPhone(db, parsed.data.phone);

        if (!salonId) {
          return ok({ found: false, phone: parsed.data.phone, canonicalPhone: canonical });
        }

        const dossier = await fetchSalonDossier(db, salonId);
        if (!dossier) return ok({ found: false, phone: parsed.data.phone });

        return ok({ found: true, matchedContact, salon: dossier });
      }

      case "identify_caller": {
        const parsed = lookupByPhoneArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("Numéro de téléphone invalide.");

        const { salonId, matchedContact } = await resolveSalonByPhone(db, parsed.data.phone);
        if (!salonId) return ok({ found: false });

        const salon = await db.salon.findUnique({
          where: { id: salonId },
          select: { name: true, contactName: true, assignedTo: { select: { name: true } } },
        });
        if (!salon) return ok({ found: false });

        return ok({
          found: true,
          salonName: salon.name,
          contactFirstName: firstName(matchedContact?.name ?? salon.contactName),
          assignedRepFirstName: firstName(salon.assignedTo?.name),
        });
      }

      case "search_salons": {
        const parsed = searchSalonsArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) return fail("Paramètres de recherche invalides.");
        const { query, status, gtmPriority, origin, ownerEmail, limit } = parsed.data;

        const andClauses: Prisma.SalonWhereInput[] = [];
        const originWhere = buildOriginWhere(origin);
        if (originWhere) andClauses.push(originWhere);

        if (ownerEmail) {
          const ownerId = await resolveUserId(db, ownerEmail);
          if (!ownerId) return ok({ count: 0, salons: [], note: `Aucun commercial trouvé pour "${ownerEmail}".` });
          andClauses.push({ assignedToId: ownerId });
        }

        if (query) {
          const pTerm = phoneSearchTerm(query);
          const phoneMatches = pTerm
            ? await db.$queryRaw<{ id: string }[]>`
                SELECT id FROM "Salon"
                WHERE "archivedAt" IS NULL AND phone IS NOT NULL
                  AND salon_phone_canonical(phone) LIKE ${`%${pTerm}%`}
                LIMIT 25
              `
            : [];
          andClauses.push({
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { contactName: { contains: query, mode: "insensitive" } },
              { contactEmail: { contains: query, mode: "insensitive" } },
              { instagram: { contains: query.replace(/^@/, ""), mode: "insensitive" } },
              { address: { contains: query, mode: "insensitive" } },
              ...(phoneMatches.length ? [{ id: { in: phoneMatches.map((r) => r.id) } }] : []),
            ],
          });
        }

        const salons = await db.salon.findMany({
          where: {
            archivedAt: null,
            ...(status ? { status: status as SalonStatus } : {}),
            ...(gtmPriority ? { gtmPriority } : {}),
            ...(andClauses.length ? { AND: andClauses } : {}),
          },
          orderBy: [{ gtmScore: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
          take: limit,
          select: {
            id: true,
            name: true,
            status: true,
            phone: true,
            contactName: true,
            instagram: true,
            address: true,
            gtmPriority: true,
            gtmScore: true,
            gtmAngle: true,
            sourceLabel: true,
            acquisitionChannel: true,
            assignedTo: { select: { name: true, email: true } },
            opportunities: { orderBy: { createdAt: "desc" }, take: 1, select: { stage: true, atRisk: true } },
          },
        });

        return ok({
          count: salons.length,
          salons: salons.map((s) => ({
            id: s.id,
            url: `https://crm.glaura.ai/salons/${s.id}`,
            name: s.name,
            status: s.status,
            stage: s.opportunities[0]?.stage ?? null,
            atRisk: s.opportunities[0]?.atRisk ?? false,
            phone: s.phone,
            contactName: s.contactName,
            instagram: s.instagram ? `@${s.instagram}` : null,
            address: s.address,
            gtmPriority: s.gtmPriority,
            gtmScore: s.gtmScore,
            gtmAngle: s.gtmAngle,
            sourceLabel: s.sourceLabel,
            acquisitionChannel: s.acquisitionChannel,
            assignedTo: s.assignedTo?.name ?? s.assignedTo?.email ?? "Non attribué",
          })),
        });
      }

      case "get_salon_details": {
        const parsed = getSalonDetailsArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("salonId requis.");
        const dossier = await fetchSalonDossier(db, parsed.data.salonId);
        if (!dossier) return fail(`Salon introuvable (${parsed.data.salonId}).`);
        return ok(dossier);
      }

      case "list_tasks": {
        const parsed = listTasksArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) return fail("Paramètres de tâches invalides.");
        const ownerId = parsed.data.ownerEmail ? await resolveUserId(db, parsed.data.ownerEmail) : null;
        if (parsed.data.ownerEmail && !ownerId) {
          return ok({ count: 0, tasks: [], note: `Aucun commercial trouvé pour "${parsed.data.ownerEmail}".` });
        }

        const tasks = await db.salesTask.findMany({
          where: {
            doneAt: null,
            ...(ownerId ? { assignedToId: ownerId } : {}),
            ...(parsed.data.salonId ? { salonId: parsed.data.salonId } : {}),
          },
          orderBy: { dueAt: "asc" },
          take: parsed.data.limit,
          select: {
            id: true,
            title: true,
            dueAt: true,
            context: true,
            assignedTo: { select: { name: true, email: true } },
            salon: { select: { id: true, name: true, phone: true, gtmPriority: true } },
          },
        });

        return ok({
          count: tasks.length,
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            dueAt: t.dueAt,
            overdue: t.dueAt.getTime() < Date.now(),
            context: t.context,
            assignedTo: t.assignedTo.name ?? t.assignedTo.email,
            salon: t.salon
              ? {
                  id: t.salon.id,
                  name: t.salon.name,
                  phone: t.salon.phone,
                  gtmPriority: t.salon.gtmPriority,
                  url: `https://crm.glaura.ai/salons/${t.salon.id}`,
                }
              : null,
          })),
        });
      }

      case "get_pipeline_summary": {
        const parsed = pipelineSummaryArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) return fail("Paramètres invalides.");
        const ownerId = parsed.data.ownerEmail ? await resolveUserId(db, parsed.data.ownerEmail) : null;

        const [stageCounts, atRiskCount, pendingSuggestions, recentWebsiteLeads] = await Promise.all([
          db.opportunity.groupBy({
            by: ["stage"],
            where: ownerId ? { ownerId } : undefined,
            _count: { _all: true },
          }),
          db.opportunity.count({
            where: {
              atRisk: true,
              stage: { notIn: ["SIGNE", "ENCAISSE", "PERDU"] },
              ...(ownerId ? { ownerId } : {}),
            },
          }),
          db.agentSuggestion.count({
            where: { status: "PENDING", ...(ownerId ? { assignedToId: ownerId } : {}) },
          }),
          db.salon.count({
            where: {
              archivedAt: null,
              createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
              ...(buildOriginWhere("website") ?? {}),
            },
          }),
        ]);

        return ok({
          opportunitiesByStage: Object.fromEntries(stageCounts.map((r) => [r.stage, r._count._all])),
          atRiskOpportunities: atRiskCount,
          pendingAgentSuggestions: pendingSuggestions,
          websiteLeadsLast7Days: recentWebsiteLeads,
        });
      }

      case "log_call_note": {
        const parsed = logCallNoteArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("salonId et notes sont requis.");

        const salon = await db.salon.findFirst({
          where: { id: parsed.data.salonId, archivedAt: null },
          select: { id: true, name: true, assignedToId: true },
        });
        if (!salon) return fail(`Salon introuvable (${parsed.data.salonId}).`);

        const nextActionAt = parseOptionalIsoDate(parsed.data.nextActionDate);
        const now = new Date();

        const [activity] = await db.$transaction([
          db.activity.create({
            data: {
              salonId: salon.id,
              userId: salon.assignedToId,
              type: parsed.data.type as ActivityType,
              notes: parsed.data.notes,
            },
            select: { id: true, type: true, createdAt: true },
          }),
          db.salon.update({
            where: { id: salon.id },
            data: {
              lastContactedAt: now,
              ...(nextActionAt ? { nextActionAt } : {}),
            },
          }),
        ]);

        return ok({
          ok: true,
          activityId: activity.id,
          salonId: salon.id,
          salonName: salon.name,
          type: activity.type,
          nextActionAt,
        });
      }

      case "create_sales_task": {
        const parsed = createSalesTaskArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("salonId et title sont requis.");

        const salon = await db.salon.findFirst({
          where: { id: parsed.data.salonId, archivedAt: null },
          select: { id: true, name: true, assignedToId: true },
        });
        if (!salon) return fail(`Salon introuvable (${parsed.data.salonId}).`);

        let assigneeId = parsed.data.ownerEmail
          ? await resolveUserId(db, parsed.data.ownerEmail)
          : salon.assignedToId;

        if (!assigneeId) {
          const fallbackUser = await db.user.findFirst({
            where: { active: true, role: { in: ["ADMIN", "MANAGER", "COMMERCIAL"] } },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          });
          assigneeId = fallbackUser?.id ?? null;
        }
        if (!assigneeId) return fail("Aucun utilisateur actif disponible pour assigner la tâche.");

        const dueAt = parseOptionalIsoDate(parsed.data.dueDate) ?? new Date(Date.now() + 24 * 60 * 60 * 1000);
        const task = await db.salesTask.create({
          data: {
            salonId: salon.id,
            assignedToId: assigneeId,
            title: parsed.data.title,
            context: parsed.data.context ?? null,
            dueAt,
          },
          select: { id: true, title: true, dueAt: true },
        });

        return ok({
          ok: true,
          taskId: task.id,
          salonId: salon.id,
          salonName: salon.name,
          title: task.title,
          dueAt: task.dueAt,
        });
      }

      case "create_inbound_lead": {
        const parsed = createInboundLeadArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("name et phone valides sont requis.");
        const { name: contactName, phone, salon: salonLabel, email, instagram, bookingUrl, notes } = parsed.data;

        const cleanPhone = phone.replace(/\s+/g, "");
        const externalRef = `allo_lead_phone:${cleanPhone}`;
        const salonName = salonLabel?.trim() || contactName;

        const existing = await db.salon.findFirst({
          where: { externalRef },
          select: { id: true, assignedToId: true, notes: true },
        });

        const formattedNote = [
          "Lead entrant capté via Allo IA.",
          notes ? notes : null,
        ]
          .filter(Boolean)
          .join("\n");

        const attribution = classifyAcquisition({ utmSource: "allo_inbound", attributionTracked: true });

        const salon = existing
          ? await db.salon.update({
              where: { id: existing.id },
              data: {
                name: salonName,
                contactName,
                contactEmail: email ?? undefined,
                phone,
                instagram: instagram ?? undefined,
                bookingUrl: bookingUrl ?? undefined,
                bookingTool: detectBookingTool(bookingUrl),
                status: "INTERESSE",
                leadTemperature: "CHAUD",
                notes: existing.notes ? `${existing.notes}\n\n${formattedNote}` : formattedNote,
              },
              select: { id: true, name: true, assignedToId: true },
            })
          : await db.salon.create({
              data: {
                name: salonName,
                slug: await reserveSalonSlug(db, slugify(salonName)),
                contactName,
                contactEmail: email ?? null,
                phone,
                instagram: instagram ?? null,
                bookingUrl: bookingUrl ?? null,
                bookingTool: detectBookingTool(bookingUrl),
                source: "MANUAL",
                sourceLabel: "Rappel Allo IA",
                externalRef,
                status: "INTERESSE",
                leadTemperature: "CHAUD",
                notes: formattedNote,
                nextActionAt: new Date(),
                ...attribution,
              },
              select: { id: true, name: true, assignedToId: true },
            });

        let assignedRepId = salon.assignedToId;
        if (!existing && !assignedRepId && db === defaultPrisma) {
          const { assignInboundRoundRobin } = await import("@/lib/pipeline/actions");
          assignedRepId = await assignInboundRoundRobin(salon.id).catch(() => null);
          if (assignedRepId) {
            await db.salesTask
              .create({
                data: {
                  title: "Appeler sous 48 h — lead entrant Allo IA",
                  context: formattedNote,
                  assignedToId: assignedRepId,
                  salonId: salon.id,
                  dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
                },
              })
              .catch(() => undefined);
          }
        }

        return ok({
          ok: true,
          created: !existing,
          salonId: salon.id,
          salonName: salon.name,
          assignedRepId,
          url: `https://crm.glaura.ai/salons/${salon.id}`,
        });
      }

      case "propose_crm_update": {
        const parsed = proposeCrmUpdateArgs.safeParse(rawArgs);
        if (!parsed.success) return fail("salonId et summary sont requis.");

        const salon = await db.salon.findFirst({
          where: { id: parsed.data.salonId, archivedAt: null },
          select: {
            id: true,
            name: true,
            assignedToId: true,
            opportunities: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, stage: true } },
          },
        });
        if (!salon) return fail(`Salon introuvable (${parsed.data.salonId}).`);

        const opp = salon.opportunities[0] ?? null;
        const kind = parsed.data.proposedStage ? "STAGE_CHANGE" : "QUALIFICATION_UPDATE";

        const suggestion = await db.agentSuggestion.create({
          data: {
            agent: "ECHO",
            kind,
            targetType: opp ? "OPPORTUNITY" : "SALON",
            targetId: opp?.id ?? salon.id,
            salonId: salon.id,
            opportunityId: opp?.id ?? null,
            assignedToId: salon.assignedToId,
            title: parsed.data.summary,
            proposedPayload: {
              ...(parsed.data.proposedStage ? { stage: parsed.data.proposedStage } : {}),
              ...(parsed.data.nextStep ? { nextStep: parsed.data.nextStep } : {}),
              ...(parsed.data.qualificationNote ? { notes: parsed.data.qualificationNote } : {}),
            },
            generationReport: {
              actionsTaken: ["Proposition créée via Glaura CRM MCP (Allo IA)"],
              assumptions: [],
              toVerify: ["Valider ou ajuster avant application dans le pipeline"],
              sources: ["Allo IA MCP"],
            },
          },
          select: { id: true, status: true, kind: true },
        });

        return ok({
          ok: true,
          suggestionId: suggestion.id,
          status: suggestion.status,
          kind: suggestion.kind,
          salonId: salon.id,
          reviewUrl: "https://crm.glaura.ai/suggestions",
        });
      }

      default:
        return fail(`Outil inconnu : ${name}`);
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Erreur interne lors de l'exécution de l'outil.");
  }
}

// ── JSON-RPC 2.0 Dispatcher ──────────────────────────────────────

function negotiateProtocolVersion(requested: unknown): string {
  if (typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)) {
    return requested;
  }
  return DEFAULT_PROTOCOL_VERSION;
}

export async function handleSingleJsonRpc(
  message: unknown,
  db: DbClient = defaultPrisma,
): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid JSON-RPC request" },
    };
  }

  const req = message as JsonRpcRequest;
  const hasId = Object.prototype.hasOwnProperty.call(req, "id") && req.id !== undefined;
  const id: JsonRpcId = hasId ? (req.id ?? null) : null;

  if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || !req.method) {
    if (!hasId) return null;
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 envelope" },
    };
  }

  // Notifications carry no `id` and expect no JSON-RPC response body (HTTP 202).
  if (!hasId || req.method.startsWith("notifications/")) {
    return null;
  }

  switch (req.method) {
    case "initialize": {
      const protocolVersion = negotiateProtocolVersion(req.params?.protocolVersion);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
          instructions: MCP_SERVER_INSTRUCTIONS,
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };

    case "tools/call": {
      const toolName = typeof req.params?.name === "string" ? req.params.name : "";
      if (!toolName) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Missing tool name in params.name" },
        };
      }
      const exists = MCP_TOOLS.some((t) => t.name === toolName);
      if (!exists) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown tool: ${toolName}` },
        };
      }
      const result = await executeMcpTool(toolName, req.params?.arguments ?? {}, db);
      return { jsonrpc: "2.0", id, result };
    }

    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };

    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };

    default:
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
  }
}

export async function handleMcpPayload(
  payload: unknown,
  db: DbClient = defaultPrisma,
): Promise<{ status: number; body: JsonRpcResponse | JsonRpcResponse[] | null }> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return {
        status: 400,
        body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Empty JSON-RPC batch" } },
      };
    }
    const responses = (await Promise.all(payload.map((item) => handleSingleJsonRpc(item, db)))).filter(
      (r): r is JsonRpcResponse => r !== null,
    );
    if (responses.length === 0) return { status: 202, body: null };
    return { status: 200, body: responses };
  }

  const single = await handleSingleJsonRpc(payload, db);
  if (!single) return { status: 202, body: null };
  return { status: 200, body: single };
}
