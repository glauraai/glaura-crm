import { getDb } from "@/lib/firebase-admin";
import { prisma } from "@/lib/db";

export type InboxConfig = {
  token: string;
  accountId: string;
  version: string;
  host: "graph.instagram.com" | "graph.facebook.com";
  ownerIds: string[];
  username?: string;
  providerId?: string;
  // null = main Glaura account; otherwise the rep who owns the connected account.
  providerKey?: string | null;
  ownerUserId?: string | null;
};

// Firebase owns token renewal and webhook delivery. Read its private vault at
// request time; do not duplicate a rotating token in the CRM environment.
const GLAURA_USERNAMES = new Set(["glaura.app", "glaura.pro"]);

const REP_KEY_PREFIX = "crm_";

// A rep's own account: token in the Firebase vault, identity in Postgres, no glaura username guard.
async function repInboxConfig(providerKey: string): Promise<InboxConfig | null> {
  const account = await prisma.instagramAccount.findFirst({ where: { providerKey, status: "active" } });
  if (!account) return null;
  const credentials = (await getDb().collection("instagramCredentials").doc(providerKey).get()).data();
  const token = credentials?.accessToken;
  const accountId = credentials?.instagramUserId || account.instagramUserId;
  if (typeof token !== "string" || !token.trim() || token === "__managed__" || typeof accountId !== "string" || !accountId) return null;
  return { token, accountId, host: "graph.instagram.com", version: "v23.0", username: account.username.toLowerCase(), providerId: providerKey,
    providerKey, ownerUserId: account.userId, ownerIds: [...new Set([accountId, account.instagramUserId, account.igBusinessId])] };
}

// No argument = the main Glaura account. Pass a conversation's providerKey ("crm_<userId>") for a rep's account.
export async function inboxConfig(providerKey?: string | null): Promise<InboxConfig | null> {
  const providerId = process.env.CRM_INSTAGRAM_PROVIDER_ID?.trim();
  const repKey = providerKey?.startsWith(REP_KEY_PREFIX) ? providerKey : providerId?.startsWith(REP_KEY_PREFIX) ? providerId : null;
  if (repKey) return repInboxConfig(repKey);
  if (providerId) {
    const db = getDb();
    const [profileDoc, credentialsDoc] = await Promise.all([
      db.collection("userProfile").doc(providerId).get(),
      db.collection("instagramCredentials").doc(providerId).get(),
    ]);
    const profile = profileDoc.data();
    const credentials = credentialsDoc.data();
    const username = String(profile?.instagramUsername ?? "").replace(/^@/, "").toLowerCase();
    if (!profile?.instagramConnected) return null;
    const token = credentials?.accessToken;
    const accountId = credentials?.instagramUserId || profile.instagramUserId;
    // Pin by the stable Instagram id when configured (usernames change: glaura.app → glaura.pro).
    const pinnedId = process.env.CRM_INSTAGRAM_ACCOUNT_ID?.trim();
    const ids = [accountId, profile.instagramUserId, profile.instagramBusinessAccountId];
    if (pinnedId ? !ids.includes(pinnedId) : !GLAURA_USERNAMES.has(username)) return null;
    if (typeof token !== "string" || !token.trim() || token === "__managed__" || typeof accountId !== "string" || !accountId) return null;
    return { token, accountId, host: "graph.instagram.com", version: "v23.0", username, providerId, providerKey: null, ownerUserId: null,
      ownerIds: [...new Set([accountId, profile.instagramUserId, profile.instagramBusinessAccountId].filter((id): id is string => typeof id === "string" && !!id))],
    };
  }
  // Compatibility for a separately configured Facebook Login connection.
  const token = process.env.IG_MESSAGING_TOKEN;
  const accountId = process.env.IG_GRAPH_USER_ID;
  const version = process.env.IG_GRAPH_VERSION ?? "v25.0";
  return token && accountId && /^v\d+\.\d+$/.test(version)
    ? { token, accountId, version, host: "graph.facebook.com", ownerIds: [accountId] } : null;
}

export async function metaRequest<T>(path: string, options?: { method: "POST"; body: unknown }, connection?: InboxConfig): Promise<T> {
  const config = connection ?? await inboxConfig();
  if (!config) throw new Error("La connexion de messagerie Instagram n’est pas configurée.");
  const url = new URL(`https://${config.host}/${config.version}/${path}`);
  const response = await fetch(url, { method: options?.method ?? "GET", headers: { Authorization: `Bearer ${config.token}`, ...(options ? { "Content-Type": "application/json" } : {}) }, ...(options ? { body: JSON.stringify(options.body) } : {}), cache: "no-store", signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("Meta a refusé la demande. Vérifiez les permissions de messagerie et la validité de la connexion.");
  return response.json() as Promise<T>;
}
