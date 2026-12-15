/**
 * Subcategory deletion cleanup, ported from goglow-admin's deleteSubcategoryWithCleanup:
 *  1. services of the subcategory (isDeleted == false) are soft-deleted (isDeleted: true);
 *  2. if there were any, the subcategory is only deactivated (is_active: false), else its doc is deleted;
 *  3. every non-deleted agent loses the id from categorySubcategories[*] lists and from the
 *     subcategoryServices keys.
 * Writes are chunked into batches well under Firestore's 500-op limit.
 */
import { AGENTS, SERVICES, SUBCATEGORIES } from "./paths";

export const BATCH_LIMIT = 450;

export type AgentSnapshot = { id: string; categorySubcategories: unknown; subcategoryServices: unknown };

export type CleanupOp =
  | { kind: "service-soft-delete"; id: string }
  | { kind: "agent-update"; id: string; data: { categorySubcategories: Record<string, unknown>; subcategoryServices: Record<string, unknown> } }
  | { kind: "subcategory-deactivate"; id: string }
  | { kind: "subcategory-delete"; id: string };

export type CleanupPlan = {
  subcategoryId: string;
  ops: CleanupOp[];
  counts: { services: number; agents: number; subcategory: "deactivate" | "delete" };
};

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Immutable removal of `subcategoryId` from an agent's two maps. `changed` is false when nothing referenced it. */
export function cleanAgentMaps(agent: AgentSnapshot, subcategoryId: string) {
  const cats = isPlainObject(agent.categorySubcategories) ? agent.categorySubcategories : {};
  const subs = isPlainObject(agent.subcategoryServices) ? agent.subcategoryServices : {};
  let changed = false;
  const categorySubcategories = Object.fromEntries(
    Object.entries(cats).map(([catId, list]) => {
      if (Array.isArray(list) && list.includes(subcategoryId)) {
        changed = true;
        return [catId, list.filter((x) => x !== subcategoryId)];
      }
      return [catId, list];
    }),
  );
  const subcategoryServices = Object.fromEntries(Object.entries(subs).filter(([key]) => key !== subcategoryId));
  if (Object.keys(subs).length !== Object.keys(subcategoryServices).length) changed = true;
  return { changed, categorySubcategories, subcategoryServices };
}

export function planSubcategoryCleanup(input: { subcategoryId: string; serviceIds: readonly string[]; agents: readonly AgentSnapshot[] }): CleanupPlan {
  const { subcategoryId } = input;
  const serviceIds = [...new Set(input.serviceIds)];
  const agentOps: CleanupOp[] = input.agents.flatMap((a) => {
    const r = cleanAgentMaps(a, subcategoryId);
    return r.changed ? [{ kind: "agent-update" as const, id: a.id, data: { categorySubcategories: r.categorySubcategories, subcategoryServices: r.subcategoryServices } }] : [];
  });
  const subcategory = serviceIds.length > 0 ? "deactivate" : "delete";
  // The subcategory op goes last: if a chunk fails midway the doc still exists and the deletion can be retried.
  const ops: CleanupOp[] = [
    ...serviceIds.map((id) => ({ kind: "service-soft-delete" as const, id })),
    ...agentOps,
    { kind: subcategory === "deactivate" ? "subcategory-deactivate" : "subcategory-delete", id: subcategoryId },
  ];
  return { subcategoryId, ops, counts: { services: serviceIds.length, agents: agentOps.length, subcategory } };
}

export function chunkOps<T>(ops: readonly T[], size = BATCH_LIMIT): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < ops.length; i += size) chunks.push(ops.slice(i, i + size));
  return chunks;
}

/** Minimal Firestore surface (satisfied by firebase-admin's Firestore) so the executor is testable. */
export interface BatchLike {
  update(ref: unknown, data: Record<string, unknown>): unknown;
  delete(ref: unknown): unknown;
  commit(): Promise<unknown>;
}
export interface DbLike {
  collection(name: string): { doc(id: string): unknown };
  batch(): BatchLike;
}

/** Applies the plan in sequential batches. Returns the number of committed batches. */
export async function executeCleanupPlan(db: DbLike, plan: CleanupPlan, size = BATCH_LIMIT): Promise<number> {
  const chunks = chunkOps(plan.ops, size);
  for (const chunk of chunks) {
    const batch = db.batch();
    for (const op of chunk) {
      switch (op.kind) {
        case "service-soft-delete": batch.update(db.collection(SERVICES).doc(op.id), { isDeleted: true }); break;
        case "agent-update": batch.update(db.collection(AGENTS).doc(op.id), op.data); break;
        case "subcategory-deactivate": batch.update(db.collection(SUBCATEGORIES).doc(op.id), { is_active: false }); break;
        case "subcategory-delete": batch.delete(db.collection(SUBCATEGORIES).doc(op.id)); break;
      }
    }
    await batch.commit();
  }
  return chunks.length;
}
