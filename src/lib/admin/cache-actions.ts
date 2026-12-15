"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/access";
import { logAdminAction } from "./audit";
import { invalidateAdmin } from "./cache";
import { isRefreshScope, REFRESH_SCOPES } from "./cache-scopes";

/** "Actualiser" button: drops the cached data of one admin page so the next render re-reads the source. Admin only, audited. */
export async function refreshAdminCache(fd: FormData): Promise<void> {
  const user = await requireAdmin();
  const scope = fd.get("scope");
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: "admin.cache_refresh", targetType: "cache" };
  if (!isRefreshScope(scope)) {
    await logAdminAction({ ...actor, targetId: null, ok: false, error: "validation: scope inconnu" });
    return;
  }
  const { path, tags } = REFRESH_SCOPES[scope];
  invalidateAdmin(tags);
  await logAdminAction({ ...actor, targetId: scope, payload: { tags }, ok: true });
  revalidatePath(path);
}
