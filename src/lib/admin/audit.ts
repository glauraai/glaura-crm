import "server-only";
import { prisma } from "@/lib/db";

export type AdminAuditEntry = {
  actorId: string;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  payload?: Record<string, unknown> | null;
  ok: boolean;
  error?: string | null;
};

/** Records a platform-admin action. Never throws: an audit failure must not break the action. */
export async function logAdminAction(entry: AdminAuditEntry): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorId: entry.actorId,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        payload: entry.payload ? (JSON.parse(JSON.stringify(entry.payload)) as object) : undefined,
        ok: entry.ok,
        error: entry.error ?? null,
      },
    });
  } catch (err) {
    console.error("[admin-audit] écriture impossible", entry.action, err);
  }
}
