import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { cached, TAGS, TTL } from "../cache";
import { paginate } from "../providers/list-logic";
import { QUERY_PAGE_SIZE, toQueryRow } from "./queries-logic";
import { pageVideos, toVideoRow, VIDEO_COLLECTIONS, type VideoParams, type VideoRow, type VideoStats } from "./videos-logic";

const FIELDS = [
  "caption", "username", "thumbnail", "videoUrl", "status", "isDeleted", "isBoosted", "createdAt",
  "uploaderId", "serviceProviderId", "userId", "uid", "ownerId", "createdBy", "customerId",
] as const;

/**
 * Both collections are read once with a field mask (like the providers list):
 * `createdAt` is not a reliably typed field (Flutter parses it from a string) so a
 * server-side range/orderBy would silently drop or misorder docs, and the
 * status/type/priority/date/text filters then are plain functions. The Flutter
 * admin instead paginates each collection separately and re-sorts per batch,
 * which gives a wrong global order.
 */
export async function loadAllVideos(): Promise<VideoRow[]> {
  const db = getDb();
  const snaps = await Promise.all(VIDEO_COLLECTIONS.map((c) => db.collection(c).select(...FIELDS).get()));
  return snaps.flatMap((snap, i) => snap.docs.map((d) => toVideoRow(VIDEO_COLLECTIONS[i], d.id, d.data())));
}

const content = (tag: string) => ({ ttl: TTL.content, tags: [tag] });

/** The videos snapshot is cached 6 h; filtering and paging stay live on it. */
export async function loadVideoPage(params: VideoParams) {
  const { data, fetchedAt } = await cached(loadAllVideos, ["videos-snapshot"], content(TAGS.videos));
  return { ...pageVideos(data, params), fetchedAt };
}

/** KPI counters via Firestore count() aggregations (1 read per 1000 docs, no document transfer). */
async function fetchVideoStats(): Promise<VideoStats> {
  const db = getDb();
  const count = async (collection: string, status?: string) => {
    const base = db.collection(collection);
    const q = status ? base.where("status", "==", status) : base;
    return (await q.count().get()).data().count;
  };
  const [vAll, cAll, vOk, cOk, vSus, cSus, vDel, cDel] = await Promise.all([
    count("videos"), count("customer_videos"),
    count("videos", "approved"), count("customer_videos", "approved"),
    count("videos", "suspended"), count("customer_videos", "suspended"),
    count("videos", "deleted"), count("customer_videos", "deleted"),
  ]);
  return { total: vAll + cAll, active: vOk + cOk, suspended: vSus + cSus, deleted: vDel + cDel, glowee: vAll, glower: cAll };
}

export async function loadVideoStats(): Promise<VideoStats & { fetchedAt: number }> {
  const { data, fetchedAt } = await cached(fetchVideoStats, ["videos-stats"], content(TAGS.videos));
  return { ...data, fetchedAt };
}

/** Salon requests (`Queries`, newest first). Read-only. */
export async function loadQueries(page: number) {
  const { data, fetchedAt } = await cached(async () => {
    const snap = await getDb().collection("Queries").orderBy("timestamp", "desc").get();
    return snap.docs.map((d) => toQueryRow(d.id, d.data()));
  }, ["queries-snapshot"], content(TAGS.queries));
  return { ...paginate(data, page, QUERY_PAGE_SIZE), fetchedAt };
}
