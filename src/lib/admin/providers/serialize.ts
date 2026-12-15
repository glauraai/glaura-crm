// Turns Firestore values (Timestamp, nested maps) into plain JSON-safe data.
import { toMillis } from "./list-logic";

export function toPlain(value: unknown): unknown {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(toPlain);
  if (value instanceof Date) return value.toISOString();
  const o = value as Record<string, unknown>;
  if (typeof o.toMillis === "function") return new Date(toMillis(o) ?? 0).toISOString();
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toPlain(v)]));
}

/** Profile fields that carry billing state, as plain data (never secrets). */
export function pickBillingFields(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(d).sort()) {
    if (key.startsWith("stripeSubscription") || key === "subscriptionPlanCode" || key === "subscriptionPlanName"
      || key === "pendingPlanChange" || key === "billingExempt" || key === "glauraEntitlements" || key === "trialEndsAt") {
      out[key] = toPlain(d[key]);
    }
  }
  return out;
}
