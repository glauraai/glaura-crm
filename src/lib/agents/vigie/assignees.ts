import { prisma } from "@/lib/db";

export type VigieConfig = {
  enabled: boolean;
  leadSlaMinutes: number;
  dmSlaMinutes: number;
  escalateHours: number;
  billingAssigneeId: string | null;
};

export const VIGIE_DEFAULTS: VigieConfig = {
  enabled: true,
  leadSlaMinutes: 60,
  dmSlaMinutes: 120,
  escalateHours: 24,
  billingAssigneeId: null,
};

export async function loadVigieConfig(): Promise<VigieConfig> {
  const row = await prisma.crmAutomationConfig.findUnique({ where: { id: "default" } });
  if (!row) return VIGIE_DEFAULTS;
  return {
    enabled: row.vigieEnabled,
    leadSlaMinutes: row.vigieLeadSlaMinutes,
    dmSlaMinutes: row.vigieDmSlaMinutes,
    escalateHours: row.vigieEscalateHours,
    billingAssigneeId: row.vigieBillingAssigneeId,
  };
}

/**
 * The admin who receives VIGIE escalations and payment tasks: the configured
 * billing assignee when still an active ADMIN, else the oldest active ADMIN.
 * Null when the CRM has no active admin (callers skip rather than mis-assign).
 */
export async function resolveVigieAdminId(configuredId: string | null): Promise<string | null> {
  if (configuredId) {
    const configured = await prisma.user.findFirst({
      where: { id: configuredId, active: true, role: "ADMIN" },
      select: { id: true },
    });
    if (configured) return configured.id;
  }
  const fallback = await prisma.user.findFirst({
    where: { active: true, role: "ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return fallback?.id ?? null;
}
