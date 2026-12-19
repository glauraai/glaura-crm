export const GENERIC_ERROR = "La connexion Instagram a échoué. Réessaie dans quelques instants.";

// POST to the Glaura gateway with the shared CRM secret. `messages` maps backend error codes to user-facing text.
export async function callBackend<T>(path: string, body: unknown, messages: Record<string, string> = {}, generic = GENERIC_ERROR): Promise<T> {
  const secret = process.env.CRM_INSTAGRAM_SECRET?.trim();
  if (!secret) throw new Error(generic);
  const base = (process.env.GLAURA_API_URL?.trim() || "https://api.glaura.ai").replace(/\/+$/, "");
  const response = await fetch(`${base}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Crm-Secret": secret },
    body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(20000), redirect: "error",
  }).catch(() => null);
  const data = response ? await response.json().catch(() => ({})) as { error?: string } : {};
  if (!response?.ok) throw new Error((data.error && messages[data.error]) || generic);
  return data as T;
}
