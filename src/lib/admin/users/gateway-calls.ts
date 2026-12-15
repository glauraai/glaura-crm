import "server-only";
import { adminGatewayFetch } from "../gateway";
import { buildGrantCreditsBody, buildRefundBody } from "./payloads";

export type CallResult<T> = { ok: true; data: T } | { ok: false; error: string };
type Envelope = { success?: boolean; message?: string; error?: string };

// Both endpoints are routed by the gateway (api/routeGroups/credits.js and bookings.js).
async function post<T extends Envelope>(path: string, body: unknown): Promise<CallResult<T>> {
  const res = await adminGatewayFetch<T>(path, { method: "POST", body, timeoutMs: 45_000 });
  if (!res.ok) return { ok: false, error: res.error };
  if (res.data.success === false) return { ok: false, error: res.data.message ?? res.data.error ?? "Opération refusée par le serveur." };
  return { ok: true, data: res.data };
}

export type GrantResult = Envelope & { alreadyGranted?: boolean; newBalanceEuros?: number };
export type RefundResult = Envelope & { amountRefundedCents?: number; creditsRestored?: boolean; giftCardReversed?: boolean; emailSent?: boolean; emailSkippedReason?: string | null };

export const grantCredits = (d: Parameters<typeof buildGrantCreditsBody>[0]) => post<GrantResult>("/adminGrantCredits", buildGrantCreditsBody(d));
export const refundBooking = (d: Parameters<typeof buildRefundBody>[0]) => post<RefundResult>("/adminRefundBooking", buildRefundBody(d));
