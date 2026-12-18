import { prisma } from "@/lib/db";
import { STATE_TTL_MS, verifyState } from "./connect-state";

const DEFAULT_REDIRECT = "https://crm.glaura.ai/instagram/callback";
const BASE_SCOPES = ["instagram_business_basic", "instagram_business_manage_messages"];
const COMMENTS_SCOPE = "instagram_business_manage_comments";

export const redirectUri = () => process.env.CRM_INSTAGRAM_REDIRECT_URI?.trim() || DEFAULT_REDIRECT;

export function buildAuthorizeUrl(state: string, includeComments: boolean) {
  const clientId = process.env.INSTAGRAM_APP_ID?.trim();
  if (!clientId) throw new Error("La connexion Instagram n’est pas configurée sur le serveur.");
  const url = new URL("https://api.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("force_reauth", "true");
  url.searchParams.set("scope", [...BASE_SCOPES, ...(includeComments ? [COMMENTS_SCOPE] : [])].join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

const BACKEND_MESSAGES: Record<string, string> = {
  ALREADY_CONNECTED_ELSEWHERE: "Ce compte Instagram est déjà connecté à un autre membre de l’équipe ou à un salon.",
  NOT_PROFESSIONAL: "Ce compte n’est pas un compte professionnel. Passe-le en compte professionnel (Créateur ou Entreprise) dans Instagram, puis réessaie.",
};
const META_MESSAGES: Record<string, string> = {
  access_denied: "Connexion annulée : tu n’as pas autorisé l’accès à ton compte Instagram.",
};
const GENERIC_ERROR = "La connexion Instagram a échoué. Réessaie dans quelques instants.";

type BackendResult = { username: string; igBusinessId: string; instagramUserId: string; scopes: string[]; tokenExpiresAt?: string | null };

async function callBackend<T>(path: string, body: unknown): Promise<T> {
  const secret = process.env.CRM_INSTAGRAM_SECRET?.trim();
  if (!secret) throw new Error(GENERIC_ERROR);
  const base = (process.env.GLAURA_API_URL?.trim() || "https://api.glaura.ai").replace(/\/+$/, "");
  const response = await fetch(`${base}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Crm-Secret": secret },
    body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(20000), redirect: "error",
  }).catch(() => null);
  const data = response ? await response.json().catch(() => ({})) as { error?: string } : {};
  if (!response?.ok) throw new Error((data.error && BACKEND_MESSAGES[data.error]) || GENERIC_ERROR);
  return data as T;
}

// The backend keeps the token in Firestore; only the public identity is stored here.
export async function connectAccount(userId: string, code: string) {
  const result = await callBackend<BackendResult>("/crm/instagram/connect", { crmUserId: userId, code, redirectUri: redirectUri() });
  const identity = {
    igBusinessId: result.igBusinessId, instagramUserId: result.instagramUserId, username: result.username,
    scopes: result.scopes ?? [], status: "active", lastError: null,
    tokenExpiresAt: result.tokenExpiresAt ? new Date(result.tokenExpiresAt) : null,
  };
  await prisma.instagramAccount.upsert({ where: { userId }, create: { userId, providerKey: `crm_${userId}`, ...identity }, update: identity });
}

export async function disconnectAccount(userId: string) {
  await callBackend("/crm/instagram/disconnect", { crmUserId: userId });
  await prisma.instagramAccount.updateMany({ where: { userId }, data: { status: "disconnected", lastError: null } });
}

const toCompte = (key: "error" | "connected", value: string) => `/instagram/compte?${key}=${encodeURIComponent(value)}`;

export async function handleInstagramCallback(input: { userId: string; params: URLSearchParams; cookie: string | undefined; now?: Date }) {
  const { userId, params, cookie, now } = input;
  if (!verifyState({ param: params.get("state"), cookie, userId, now })) {
    return { redirectTo: toCompte("error", `La demande de connexion a expiré ou n’est pas valide (valable ${STATE_TTL_MS / 60000} minutes). Réessaie.`) };
  }
  const metaError = params.get("error");
  if (metaError) return { redirectTo: toCompte("error", META_MESSAGES[metaError] ?? GENERIC_ERROR) };
  // Meta appends "#_" to the code; it is not part of it.
  const code = params.get("code")?.replace(/#_$/, "");
  if (!code) return { redirectTo: toCompte("error", GENERIC_ERROR) };
  try {
    await connectAccount(userId, code);
    return { redirectTo: "/instagram/compte?connected=1" };
  } catch (error) {
    return { redirectTo: toCompte("error", error instanceof Error ? error.message : GENERIC_ERROR) };
  }
}
