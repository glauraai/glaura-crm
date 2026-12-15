import "server-only";
import { getAuth } from "@/lib/firebase-admin";

const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000;
const DEFAULT_TOKEN_TTL_S = 3600;
let cachedToken: { value: string; expiresAt: number } | null = null;

export function gatewayBaseUrl(): string {
  return (process.env.GLAURA_GATEWAY_URL?.trim() || "https://api.glaura.ai").replace(/\/+$/, "");
}

/** Test helper: forget the cached ID token. */
export function resetGatewayTokenCache() {
  cachedToken = null;
}

export async function resolveBillingAdminToken(): Promise<string | null> {
  const staticToken = process.env.GLAURA_BILLING_ADMIN_TOKEN?.trim();
  if (staticToken) return staticToken;

  const webApiKey = process.env.FIREBASE_WEB_API_KEY?.trim();
  const adminUid = process.env.GLAURA_BILLING_ADMIN_UID?.trim();
  if (!webApiKey || !adminUid) return null;

  if (cachedToken && cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) return cachedToken.value;

  try {
    const customToken = await getAuth().createCustomToken(adminUid, { admin: true });
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(webApiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { idToken?: string; expiresIn?: string };
    const idToken = data.idToken?.trim();
    if (!idToken) return null;
    const ttlS = Number(data.expiresIn) > 0 ? Number(data.expiresIn) : DEFAULT_TOKEN_TTL_S;
    cachedToken = { value: idToken, expiresAt: Date.now() + ttlS * 1000 };
    return idToken;
  } catch {
    return null;
  }
}

export type GatewayResult<T> = { ok: true; data: T } | { ok: false; error: string; status?: number };

export type GatewayRequest = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  timeoutMs?: number;
};

/** Authenticated call to the Glaura gateway (api.glaura.ai) as the billing admin. */
export async function adminGatewayFetch<T>(path: string, opts: GatewayRequest = {}): Promise<GatewayResult<T>> {
  const token = await resolveBillingAdminToken();
  if (!token) {
    return {
      ok: false,
      error: "Authentification passerelle non configurée (FIREBASE_WEB_API_KEY + GLAURA_BILLING_ADMIN_UID ou GLAURA_BILLING_ADMIN_TOKEN).",
    };
  }
  const url = new URL(`${gatewayBaseUrl()}/${path.replace(/^\/+/, "")}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const method = opts.method ?? "GET";
  try {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
    if (!res.ok) {
      const detail = json && typeof json === "object" ? (json.message ?? json.error) : undefined;
      return { ok: false, status: res.status, error: detail ? `Erreur passerelle (${res.status}) : ${detail}` : `Erreur passerelle (${res.status}).` };
    }
    if (json === null) return { ok: false, status: res.status, error: "Réponse de la passerelle illisible." };
    return { ok: true, data: json as T };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { ok: false, error: timedOut ? "La passerelle a mis trop de temps à répondre." : "Erreur réseau vers la passerelle." };
  }
}
