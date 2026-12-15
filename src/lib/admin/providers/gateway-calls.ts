import "server-only";
import { adminGatewayFetch, resolveBillingAdminToken } from "../gateway";
import {
  buildActivateBody, buildCancelPlanChangeBody, buildCancelSubscriptionBody, buildDeleteBody, buildDuplicateBody,
  buildEmployeeAccessBody, buildSchedulePlanChangeBody, buildSetPasswordBody, type EmployeeAccessInput,
} from "./payloads";

export type CallResult<T> = { ok: true; data: T } | { ok: false; error: string };
type Envelope = { success?: boolean; message?: string; error?: string };

// adminDeleteServiceProvider is a standalone Cloud Function (not routed by the
// gateway). Not GLAURA_FUNCTIONS_BASE_URL: that one defaults to the gateway
// (api.glaura.ai), which would 404 here.
const DEFAULT_FUNCTIONS_BASE_URL = "https://us-central1-beauty-984c8.cloudfunctions.net";
export const functionsBaseUrl = () => (process.env.GLAURA_CLOUD_FUNCTIONS_BASE_URL?.trim() || DEFAULT_FUNCTIONS_BASE_URL).replace(/\/+$/, "");

async function call<T extends Envelope>(path: string, method: "GET" | "POST", body?: unknown): Promise<CallResult<T>> {
  const res = await adminGatewayFetch<T>(path, { method, body, timeoutMs: 45_000 });
  if (!res.ok) return { ok: false, error: res.error };
  if (res.data.success === false) return { ok: false, error: res.data.message ?? res.data.error ?? "Opération refusée par le serveur." };
  return { ok: true, data: res.data };
}

const post = <T extends Envelope = Envelope>(path: string, body: unknown) => call<T>(path, "POST", body);

export const activateProvider = (d: Parameters<typeof buildActivateBody>[0]) =>
  post<Envelope & { activated?: boolean; emailSent?: boolean | null; emailSkippedReason?: string }>("/stripeBilling/admin-activate-provider", buildActivateBody(d));
export const cancelSubscription = (d: Parameters<typeof buildCancelSubscriptionBody>[0]) => post("/stripeBilling/admin-cancel-subscription", buildCancelSubscriptionBody(d));
export const schedulePlanChange = (d: Parameters<typeof buildSchedulePlanChangeBody>[0]) => post("/stripeBilling/admin-schedule-plan-change", buildSchedulePlanChangeBody(d));
export const cancelPlanChange = (d: Parameters<typeof buildCancelPlanChangeBody>[0]) => post("/stripeBilling/admin-cancel-plan-change", buildCancelPlanChangeBody(d));
export const setUserPassword = (d: Parameters<typeof buildSetPasswordBody>[0]) => post("/adminSetUserPassword", buildSetPasswordBody(d));
export const manageEmployeeAccess = (d: EmployeeAccessInput) => post("/adminManageEmployeePortalAccess", buildEmployeeAccessBody(d));
export const duplicateProvider = (d: Parameters<typeof buildDuplicateBody>[0]) =>
  post<Envelope & { data?: { newUid?: string } }>("/duplicateSPProfile", buildDuplicateBody(d));

/** Soft-deletes the provider (isDeleted=true) through the admin Cloud Function. */
export async function deleteProvider(d: Parameters<typeof buildDeleteBody>[0]): Promise<CallResult<Envelope>> {
  const token = await resolveBillingAdminToken();
  if (!token) return { ok: false, error: "Authentification administrateur non configurée." };
  try {
    const res = await fetch(`${functionsBaseUrl()}/adminDeleteServiceProvider`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(buildDeleteBody(d)),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as Envelope | null;
    if (!res.ok || json?.success !== true) return { ok: false, error: json?.message ?? `Suppression refusée (${res.status}).` };
    return { ok: true, data: json };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { ok: false, error: timedOut ? "La suppression a mis trop de temps à répondre." : "Erreur réseau lors de la suppression." };
  }
}
