import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { getDb, getMediaBucket, MEDIA_BUCKET } from "@/lib/firebase-admin";
import { AGENTS, CATEGORIES_PATH, categoryImagePath, downloadUrl, IMAGE_TYPES, type ImageType, SERVICES, SUBCATEGORIES } from "./paths";
import { chunkOps, executeCleanupPlan, planSubcategoryCleanup, type AgentSnapshot, type CleanupPlan, type DbLike } from "./cleanup";
import { chunkIn, matchingIds, normalizeQuery } from "./search";
import { nextSortOrder, sortCategories, type SortUpdate } from "./reorder";
import type { CategoryRow, ServiceHit, SubcategoryRow } from "./types";

const ms = (v: unknown): number => {
  if (v && typeof (v as { toMillis?: unknown }).toMillis === "function") return (v as { toMillis: () => number }).toMillis();
  return v instanceof Date ? v.getTime() : 0;
};
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const int = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.trunc(Number(v)) : fallback);
const categories = () => getDb().collection(CATEGORIES_PATH);

export async function listCategories(): Promise<CategoryRow[]> {
  const snap = await categories().get();
  const rows = await Promise.all(snap.docs.map(async (d) => {
    const x = d.data();
    // Flutter counts every service of the category (no isDeleted filter): kept identical.
    const count = await getDb().collection(SERVICES).where("category_id", "==", d.id).count().get();
    return {
      id: d.id, name: str(x.name), imageUrl: str(x.imageUrl), isActive: x.isActive ?? true,
      sortOrder: int(x.sortOrder), createdAtMs: ms(x.createdAt), serviceCount: count.data().count,
    } satisfies CategoryRow;
  }));
  return sortCategories(rows);
}

export async function getCategory(id: string) {
  const d = await categories().doc(id).get();
  return d.exists ? { id: d.id, name: str(d.data()?.name) } : null;
}

export async function categoryNameTaken(name: string, exceptId?: string): Promise<boolean> {
  const snap = await categories().where("name", "==", name).limit(2).get();
  return snap.docs.some((d) => d.id !== exceptId);
}

export async function uploadCategoryImage(bytes: Buffer, type: ImageType): Promise<string> {
  const path = `${categoryImagePath(new Date(), randomBytes(4).toString("hex"))}.${IMAGE_TYPES[type]}`;
  const token = randomUUID();
  await getMediaBucket().file(path).save(bytes, {
    resumable: false,
    contentType: type,
    metadata: { cacheControl: "public, max-age=2592000", metadata: { firebaseStorageDownloadTokens: token, uploadedBy: "crm-admin" } },
  });
  return downloadUrl(MEDIA_BUCKET, path, token);
}

export async function createCategory(input: { name: string; imageUrl: string }): Promise<string> {
  const all = await categories().select("sortOrder").get();
  const id = getDb().collection("categories").doc().id;
  const now = new Date();
  await categories().doc(id).set({
    id, name: input.name, imageUrl: input.imageUrl, isActive: true,
    sortOrder: nextSortOrder(all.docs.map((d) => ({ sortOrder: int(d.data().sortOrder, -1) }))),
    createdAt: now, updatedAt: now,
  });
  return id;
}

export async function updateCategory(id: string, patch: { name?: string; imageUrl?: string; isActive?: boolean }): Promise<void> {
  await categories().doc(id).update({ ...patch, updatedAt: new Date() });
}

/** Writes sortOrder (+ updatedAt) for the given categories in batches under the 500-op limit. */
export async function writeSortOrders(updates: readonly SortUpdate[]): Promise<void> {
  const now = new Date();
  for (const chunk of chunkOps(updates)) {
    const batch = getDb().batch();
    for (const u of chunk) batch.update(categories().doc(u.id), { sortOrder: u.sortOrder, updatedAt: now });
    await batch.commit();
  }
}

export async function listSubcategories(): Promise<SubcategoryRow[]> {
  const snap = await getDb().collection(SUBCATEGORIES).get();
  return snap.docs.map((d) => {
    const x = d.data();
    return {
      id: d.id, name: str(x.name), categoryId: str(x.category_id), categoryName: str(x.category_name),
      isActive: x.is_active ?? true, status: str(x.status, "approved"), rejectionReason: typeof x.rejection_reason === "string" ? x.rejection_reason : null,
      isFromAdmin: x.is_from_admin === true, createdAtMs: ms(x.created_at), requestedAtMs: x.requested_at ? ms(x.requested_at) : null,
      requestedUserName: typeof x.requested_user_name === "string" ? x.requested_user_name : null,
    } satisfies SubcategoryRow;
  });
}

export async function getSubcategory(id: string) {
  const d = await getDb().collection(SUBCATEGORIES).doc(id).get();
  if (!d.exists) return null;
  const x = d.data() ?? {};
  return { id: d.id, name: str(x.name), categoryId: str(x.category_id), status: str(x.status, "approved") };
}

export async function subcategoryNameTaken(categoryId: string, name: string, exceptId?: string): Promise<boolean> {
  const snap = await getDb().collection(SUBCATEGORIES).where("category_id", "==", categoryId).where("name", "==", name).limit(2).get();
  return snap.docs.some((d) => d.id !== exceptId);
}

/** Same document shape as Flutter's SubcategoryModel.toMap() for an admin-created subcategory. */
export async function createSubcategory(input: { categoryId: string; categoryName: string; name: string }): Promise<string> {
  const ref = getDb().collection(SUBCATEGORIES).doc();
  const now = new Date();
  await ref.set({
    id: ref.id, name: input.name, category_id: input.categoryId, category_name: input.categoryName, is_active: true, status: "approved",
    rejection_reason: null, requested_at: null, requested_user_id: null, requested_user_name: null, is_from_admin: true, created_at: now, updated_at: now,
  });
  return ref.id;
}

export async function updateSubcategory(id: string, patch: Record<string, unknown>): Promise<void> {
  await getDb().collection(SUBCATEGORIES).doc(id).update({ ...patch, updated_at: new Date() });
}

/** Reads the live services/agents referencing the subcategory and builds the cleanup plan. */
export async function planDeletion(subcategoryId: string): Promise<CleanupPlan> {
  const db = getDb();
  const [services, agents] = await Promise.all([
    db.collection(SERVICES).where("subcategory_id", "==", subcategoryId).where("isDeleted", "==", false).select().get(),
    db.collection(AGENTS).where("isDeleted", "==", false).select("categorySubcategories", "subcategoryServices").get(),
  ]);
  const agentSnaps: AgentSnapshot[] = agents.docs.map((d) => ({ id: d.id, categorySubcategories: d.get("categorySubcategories"), subcategoryServices: d.get("subcategoryServices") }));
  return planSubcategoryCleanup({ subcategoryId, serviceIds: services.docs.map((d) => d.id), agents: agentSnaps });
}

export const runCleanup = (plan: CleanupPlan) => executeCleanupPlan(getDb() as unknown as DbLike, plan);

/** Services matching the query by name (prefix, like Flutter) or belonging to a matching category/subcategory. */
export async function searchServices(query: string, cats: readonly CategoryRow[], subs: readonly SubcategoryRow[]): Promise<ServiceHit[]> {
  const q = normalizeQuery(query);
  if (!q) return [];
  const db = getDb();
  const live = () => db.collection(SERVICES).where("isDeleted", "==", false);
  const cap = q.charAt(0).toUpperCase() + q.slice(1);
  const { categoryIds, subcategoryIds } = matchingIds(cats, subs, q);
  const queries = [
    ...[...new Set([q, cap])].map((p) => live().where("service_name", ">=", p).where("service_name", "<", `${p}`).orderBy("service_name").limit(50).get()),
    ...chunkIn(categoryIds).slice(0, 3).map((c) => live().where("category_id", "in", c).limit(50).get()),
    ...chunkIn(subcategoryIds).slice(0, 3).map((c) => live().where("subcategory_id", "in", c).limit(50).get()),
  ];
  const hits = new Map<string, ServiceHit>();
  for (const snap of await Promise.all(queries)) {
    for (const d of snap.docs) hits.set(d.id, { id: d.id, name: str(d.get("service_name")), categoryId: str(d.get("category_id")), subcategoryId: str(d.get("subcategory_id")) });
  }
  return [...hits.values()].slice(0, 100);
}
