import "server-only";
import type { BillingCadence } from "@/generated/prisma/enums";
import { gatewayBaseUrl, resolveBillingAdminToken } from "@/lib/admin/gateway";
import { buildStripeOfferLinkPayload } from "./catalog";

/**
 * Requests a live Stripe Checkout payment link from api.glaura.ai (`POST /stripeBilling/admin-create-offer-link`)
 * when a Firebase providerId + billing admin auth are configured.
 */
export async function requestStripeOfferLink(input: {
  providerId: string;
  planCode: string;
  cadence: BillingCadence;
  lauraChannels: string | null;
  discountPercent?: number;
  syncIncluded?: boolean;
  extraFreeMonths?: number;
}): Promise<{ ok: true; url: string; syncExcludedFromStripe: boolean } | { ok: false; error: string }> {
  const built = buildStripeOfferLinkPayload(input);
  if (!built.ok) return built;

  const token = await resolveBillingAdminToken();
  const base = gatewayBaseUrl();
  if (!token) {
    return {
      ok: false,
      error:
        "Authentification passerelle Stripe non configurée (FIREBASE_WEB_API_KEY + GLAURA_BILLING_ADMIN_UID ou GLAURA_BILLING_ADMIN_TOKEN) — devis enregistré en brouillon.",
    };
  }

  try {
    const res = await fetch(`${base}/stripeBilling/admin-create-offer-link`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(built.body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json()) as { url?: string; checkoutUrl?: string; message?: string; error?: string };
    if (!res.ok) {
      return { ok: false, error: data.message ?? data.error ?? `Erreur passerelle Stripe (${res.status}).` };
    }
    const url = data.url ?? data.checkoutUrl;
    if (!url) return { ok: false, error: "Aucun lien retourné par la passerelle." };
    return { ok: true, url, syncExcludedFromStripe: built.syncExcludedFromStripe };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erreur réseau passerelle Stripe." };
  }
}
