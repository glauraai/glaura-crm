import { TAGS, type AdminTag } from "./cache";

/** What each "Actualiser" button clears (and which page it revalidates). */
export const REFRESH_SCOPES = {
  dashboard: { path: "/admin", tags: [TAGS.counts, TAGS.reports] },
  "rapports-reservations": { path: "/admin/rapports", tags: [TAGS.bookingsToday, TAGS.reports] },
  "rapports-activation": { path: "/admin/rapports", tags: [TAGS.reports] },
  "rapports-prestataires": { path: "/admin/rapports", tags: [TAGS.reports] },
  "rapports-activite": { path: "/admin/rapports", tags: [TAGS.reports] },
  prestataires: { path: "/admin/prestataires", tags: [TAGS.providers] },
  utilisateurs: { path: "/admin/utilisateurs", tags: [TAGS.users] },
  services: { path: "/admin/services", tags: [TAGS.services] },
  contenu: { path: "/admin/contenu", tags: [TAGS.videos, TAGS.queries] },
  facturation: { path: "/admin/facturation", tags: [TAGS.commission, TAGS.subscriptions] },
} as const satisfies Record<string, { path: string; tags: readonly AdminTag[] }>;

export type RefreshScope = keyof typeof REFRESH_SCOPES;
export const isRefreshScope = (v: unknown): v is RefreshScope => typeof v === "string" && Object.hasOwn(REFRESH_SCOPES, v);
