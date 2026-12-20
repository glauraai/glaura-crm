import { nextRoundRobinUserId } from "@/lib/pipeline/stages";

/**
 * Next round-robin rep for a lead VIGIE proposed to reassign, never handing it
 * back to the rep it is being taken from. Null when nobody else can take it.
 */
export function pickReassignTarget(
  activeRepIds: readonly string[],
  lastAssignedId: string | null,
  fromUserId: string | null,
): string | null {
  const next = nextRoundRobinUserId(activeRepIds, lastAssignedId);
  if (next === null) return null;
  if (next !== fromUserId) return next;
  const after = nextRoundRobinUserId(activeRepIds, next);
  return after === fromUserId ? null : after;
}
