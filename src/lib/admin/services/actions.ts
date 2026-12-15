"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requireAdmin } from "@/lib/access";
import type { ActionState } from "../providers/action-state";
import { logAdminAction } from "../audit";
import { invalidateAdmin, TAGS } from "../cache";
import { computeMove } from "./reorder";
import { checkImage } from "./paths";
import {
  addSubcategorySchema, approveSubcategorySchema, createCategorySchema, deleteSubcategorySchema, moveCategorySchema, rejectSubcategorySchema,
  renameSubcategorySchema, setCategoryActiveSchema, updateCategorySchema,
} from "./schemas";
import * as store from "./store";

type Done = { ok: true; message: string; audit?: Record<string, unknown> } | { ok: false; error: string };
type Spec<T> = {
  action: string;
  targetType: "service_category" | "subcategory";
  targetId: (d: T) => string | null;
  /** Audit payload, built from non-sensitive fields only. */
  payload: (d: T) => Record<string, unknown>;
  run: (d: T, fd: FormData) => Promise<Done>;
};
const fail = (error: string): Done => ({ ok: false, error });
const PATHS = ["/admin/services", "/admin/services/sous-categories"];

/** Shared pipeline: admin check -> zod validation -> run -> audit (success AND failure) -> revalidate. */
async function execute<S extends z.ZodType>(fd: FormData, schema: S, spec: Spec<z.output<S>>): Promise<ActionState> {
  const user = await requireAdmin();
  const actor = { actorId: user.id, actorEmail: user.email ?? null, action: spec.action, targetType: spec.targetType };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.message ?? "Données invalides.";
    await logAdminAction({ ...actor, targetId: null, ok: false, error: `validation: ${error}` });
    return { ok: false, message: error };
  }
  const data = parsed.data as z.output<S>;
  let done: Done;
  try {
    done = await spec.run(data, fd);
  } catch (err) {
    console.error(`[admin-services] ${spec.action}`, err);
    done = fail("Erreur inattendue, l’opération a peut-être échoué. Consultez les journaux.");
  }
  await logAdminAction({ ...actor, targetId: spec.targetId(data), payload: { ...spec.payload(data), ...(done.ok ? done.audit : {}) }, ok: done.ok, error: done.ok ? null : done.error });
  if (!done.ok) return { ok: false, message: done.error };
  invalidateAdmin([TAGS.services]);
  for (const p of PATHS) revalidatePath(p);
  return { ok: true, message: done.message };
}

/** Optional image field: null when absent, otherwise the validated upload. */
async function readImage(fd: FormData): Promise<{ ok: true; image: { bytes: Buffer; type: import("./paths").ImageType } | null } | { ok: false; error: string }> {
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: true, image: null };
  const bytes = Buffer.from(await file.arrayBuffer());
  const check = checkImage(bytes);
  return check.ok ? { ok: true, image: { bytes, type: check.type } } : { ok: false, error: check.error };
}

export async function createCategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, createCategorySchema, {
    action: "service_category.create", targetType: "service_category", targetId: () => null,
    payload: ({ name }) => ({ name, withImage: fd.get("image") instanceof File && (fd.get("image") as File).size > 0 }),
    run: async ({ name }) => {
      const img = await readImage(fd);
      if (!img.ok) return fail(img.error);
      if (await store.categoryNameTaken(name)) return fail("Une catégorie porte déjà ce nom.");
      const imageUrl = img.image ? await store.uploadCategoryImage(img.image.bytes, img.image.type) : "";
      await store.createCategory({ name, imageUrl });
      return { ok: true, message: "Catégorie ajoutée." };
    },
  });
}

export async function updateCategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, updateCategorySchema, {
    action: "service_category.update", targetType: "service_category", targetId: (d) => d.categoryId,
    payload: ({ name }) => ({ name, imageReplaced: fd.get("image") instanceof File && (fd.get("image") as File).size > 0 }),
    run: async ({ categoryId, name }) => {
      const current = await store.getCategory(categoryId);
      if (!current) return fail("Catégorie introuvable.");
      const img = await readImage(fd);
      if (!img.ok) return fail(img.error);
      const nameChanged = name !== current.name;
      if (nameChanged && (await store.categoryNameTaken(name, categoryId))) return fail("Une catégorie porte déjà ce nom.");
      if (!nameChanged && !img.image) return fail("Aucune modification.");
      const imageUrl = img.image ? await store.uploadCategoryImage(img.image.bytes, img.image.type) : undefined;
      await store.updateCategory(categoryId, { ...(nameChanged ? { name } : {}), ...(imageUrl ? { imageUrl } : {}) });
      return { ok: true, message: "Catégorie mise à jour." };
    },
  });
}

export async function setCategoryActiveAction(_prev: ActionState, fd: FormData) {
  return execute(fd, setCategoryActiveSchema, {
    action: "service_category.set_active", targetType: "service_category", targetId: (d) => d.categoryId,
    payload: ({ active }) => ({ isActive: active }),
    run: async ({ categoryId, active }) => {
      if (!(await store.getCategory(categoryId))) return fail("Catégorie introuvable.");
      await store.updateCategory(categoryId, { isActive: active });
      return { ok: true, message: active ? "Catégorie activée." : "Catégorie désactivée." };
    },
  });
}

export async function moveCategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, moveCategorySchema, {
    action: "service_category.reorder", targetType: "service_category", targetId: (d) => d.categoryId,
    payload: ({ direction }) => ({ direction }),
    run: async ({ categoryId, direction }) => {
      const updates = computeMove(await store.listCategories(), categoryId, direction);
      if (updates.length === 0) return fail("Déplacement impossible (déjà en bout de liste).");
      await store.writeSortOrders(updates);
      return { ok: true, message: "Ordre mis à jour." };
    },
  });
}

export async function addSubcategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, addSubcategorySchema, {
    action: "subcategory.create", targetType: "subcategory", targetId: () => null,
    payload: ({ categoryId, name }) => ({ categoryId, name }),
    run: async ({ categoryId, name }) => {
      const cat = await store.getCategory(categoryId);
      if (!cat) return fail("Catégorie introuvable.");
      if (await store.subcategoryNameTaken(categoryId, name)) return fail("Cette sous-catégorie existe déjà dans cette catégorie.");
      await store.createSubcategory({ categoryId, categoryName: cat.name, name });
      return { ok: true, message: "Sous-catégorie ajoutée." };
    },
  });
}

export async function renameSubcategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, renameSubcategorySchema, {
    action: "subcategory.rename", targetType: "subcategory", targetId: (d) => d.subcategoryId,
    payload: ({ name }) => ({ name }),
    run: async ({ subcategoryId, name }) => {
      const sub = await store.getSubcategory(subcategoryId);
      if (!sub) return fail("Sous-catégorie introuvable.");
      if (name === sub.name) return fail("Saisissez un nom différent.");
      if (await store.subcategoryNameTaken(sub.categoryId, name, subcategoryId)) return fail("Cette sous-catégorie existe déjà dans cette catégorie.");
      await store.updateSubcategory(subcategoryId, { name });
      return { ok: true, message: "Sous-catégorie renommée." };
    },
  });
}

async function pendingRequest(id: string) {
  const sub = await store.getSubcategory(id);
  if (!sub) return fail("Sous-catégorie introuvable.");
  if (sub.status !== "requested") return fail("Cette demande a déjà été traitée.");
  return null;
}

export async function approveSubcategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, approveSubcategorySchema, {
    action: "subcategory.approve", targetType: "subcategory", targetId: (d) => d.subcategoryId, payload: () => ({}),
    run: async ({ subcategoryId }) => {
      const blocked = await pendingRequest(subcategoryId);
      if (blocked) return blocked;
      await store.updateSubcategory(subcategoryId, { status: "approved", is_active: true });
      return { ok: true, message: "Demande approuvée." };
    },
  });
}

export async function rejectSubcategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, rejectSubcategorySchema, {
    action: "subcategory.reject", targetType: "subcategory", targetId: (d) => d.subcategoryId,
    payload: ({ reason }) => ({ reason }),
    run: async ({ subcategoryId, reason }) => {
      const blocked = await pendingRequest(subcategoryId);
      if (blocked) return blocked;
      await store.updateSubcategory(subcategoryId, { status: "rejected", rejection_reason: reason });
      return { ok: true, message: "Demande rejetée." };
    },
  });
}

export async function deleteSubcategoryAction(_prev: ActionState, fd: FormData) {
  return execute(fd, deleteSubcategorySchema, {
    action: "subcategory.delete", targetType: "subcategory", targetId: (d) => d.subcategoryId,
    payload: () => ({}),
    run: async ({ subcategoryId, confirmName }) => {
      const sub = await store.getSubcategory(subcategoryId);
      if (!sub) return fail("Sous-catégorie introuvable.");
      if (confirmName !== sub.name) return fail("Le nom saisi ne correspond pas à la sous-catégorie.");
      const plan = await store.planDeletion(subcategoryId);
      await store.runCleanup(plan);
      const { services, agents, subcategory } = plan.counts;
      return {
        ok: true,
        audit: { servicesSoftDeleted: services, agentsCleaned: agents, outcome: subcategory },
        message: `Sous-catégorie ${subcategory === "delete" ? "supprimée" : "désactivée"} · ${services} service(s) supprimé(s), ${agents} agent(s) nettoyé(s).`,
      };
    },
  });
}
