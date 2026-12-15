"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin } from "@/lib/access";
import { getDb } from "@/lib/firebase-admin";
import { logAdminAction } from "../audit";
import { invalidateAdmin, TAGS } from "../cache";
import type { ActionState } from "../providers/action-state";
import { boostSchema, deleteVideoSchema, suspendSchema } from "./schemas";
import type { VideoCollection } from "./videos-logic";

type Target = { collection: VideoCollection; videoId: string };
type Done = { ok: true; message: string; payload: Record<string, unknown> } | { ok: false; error: string };
type Spec<T extends Target> = { action: string; run: (d: T, ref: FirebaseFirestore.DocumentReference, data: Record<string, unknown>, actor: string) => Promise<Done> };

const fail = (error: string): Done => ({ ok: false, error });

/** Pipeline shared with the providers actions: admin check -> zod -> run -> audit (success and failure) -> revalidate. */
async function execute<S extends z.ZodType<Target>>(fd: FormData, schema: S, spec: Spec<z.output<S>>): Promise<ActionState> {
  const user = await requireAdmin();
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: spec.action, targetType: "video" };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? "Données invalides.";
    const [c, v] = [fd.get("collection"), fd.get("videoId")];
    await logAdminAction({ ...actor, targetId: typeof v === "string" ? `${typeof c === "string" ? c : "?"}/${v}` : null, ok: false, error: `validation: ${error}` });
    return { ok: false, message: error };
  }
  const data = parsed.data;
  const targetId = `${data.collection}/${data.videoId}`;
  let done: Done;
  try {
    const ref = getDb().collection(data.collection).doc(data.videoId);
    const snap = await ref.get();
    done = snap.exists ? await spec.run(data, ref, snap.data() ?? {}, user.email ?? user.id) : fail("Vidéo introuvable.");
  } catch (err) {
    console.error(`[admin-contenu] ${spec.action}`, targetId, err);
    done = fail("Erreur inattendue, l’opération a peut-être échoué. Consultez les journaux.");
  }
  await logAdminAction({ ...actor, targetId, payload: done.ok ? done.payload : undefined, ok: done.ok, error: done.ok ? null : done.error });
  if (!done.ok) return { ok: false, message: done.error };
  invalidateAdmin([TAGS.videos]);
  revalidatePath("/admin/contenu");
  return { ok: true, message: done.message };
}

export async function setVideoBoost(_prev: ActionState, fd: FormData) {
  return execute(fd, boostSchema, {
    action: "video.set_boost",
    run: async ({ boost }, ref, data) => {
      await ref.update({ isBoosted: boost });
      return { ok: true, message: boost ? "Vidéo mise en avant." : "Mise en avant retirée.", payload: { before: { isBoosted: data.isBoosted === true }, after: { isBoosted: boost } } };
    },
  });
}

export async function setVideoSuspended(_prev: ActionState, fd: FormData) {
  return execute(fd, suspendSchema, {
    action: "video.set_suspended",
    run: async ({ suspend }, ref, data) => {
      const before = typeof data.status === "string" ? data.status : "approved";
      if (data.isDeleted === true || before === "deleted") return fail("Cette vidéo est supprimée.");
      // Same toggle as Flutter: suspended <-> approved. Only unsuspend a suspended video.
      if (!suspend && before !== "suspended") return fail("Cette vidéo n’est pas suspendue.");
      const after = suspend ? "suspended" : "approved";
      await ref.update({ status: after });
      return { ok: true, message: suspend ? "Vidéo suspendue." : "Vidéo réactivée.", payload: { before: { status: before }, after: { status: after } } };
    },
  });
}

/**
 * Delete = soft delete, deliberately NOT the Flutter hard delete. goglow-firebase has
 * no cleanup on video delete (deleteVideo.js only removes the doc; Storage/R2 files are
 * left) but every feed and ranking index honours `isDeleted: true`, and the doc stays
 * recoverable. Provider videos are surfaced through `isLive === true` (feed V2,
 * Typesense), customer videos through `status === "approved"`, so both are switched off.
 */
export async function deleteVideoAction(_prev: ActionState, fd: FormData) {
  return execute(fd, deleteVideoSchema, {
    action: "video.delete",
    run: async ({ collection }, ref, data, actor) => {
      if (data.isDeleted === true) return fail("Cette vidéo est déjà supprimée.");
      const before = { status: typeof data.status === "string" ? data.status : null, isLive: data.isLive ?? null };
      await ref.update({
        isDeleted: true,
        status: "deleted",
        ...(collection === "videos" ? { isLive: false } : {}),
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: actor,
      });
      return { ok: true, message: "Vidéo supprimée (retirée des flux).", payload: { mode: "soft", before, after: { isDeleted: true, status: "deleted" } } };
    },
  });
}
