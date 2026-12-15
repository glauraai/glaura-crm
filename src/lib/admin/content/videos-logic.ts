// Pure helpers for the admin video list (no I/O, unit-tested).
import { z } from "zod";
import { paginate, toMillis } from "../providers/list-logic";

export const VIDEO_PAGE_SIZE = 20;
export const VIDEO_COLLECTIONS = ["videos", "customer_videos"] as const;
export type VideoCollection = (typeof VIDEO_COLLECTIONS)[number];

/** Moderation statuses seen in goglow-firebase (rules, feeds) and the Flutter admin. */
export const VIDEO_STATUSES = ["approved", "pending", "rejected", "suspended", "deleted"] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

export type VideoRow = {
  id: string;
  collection: VideoCollection;
  caption: string;
  username: string;
  thumbnail: string;
  videoUrl: string;
  status: string;
  isBoosted: boolean;
  /** Salon the video belongs to (`serviceProviderId`); for customer videos, the tagged salon. */
  providerId: string;
  uploaderId: string;
  createdAtMs: number | null;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Same owner fallback chain as the Flutter VideoModel. */
export function pickUploaderId(d: Record<string, unknown>): string {
  for (const k of ["uploaderId", "serviceProviderId", "userId", "uid", "ownerId", "createdBy", "customerId"]) {
    const v = str(d[k]);
    if (v) return v;
  }
  return "";
}

/**
 * Effective status: Flutter defaults a missing status to "approved"; a soft-deleted
 * doc (`isDeleted: true`, the flag every feed honours) reads as "deleted".
 */
export function effectiveStatus(d: { status?: unknown; isDeleted?: unknown }): string {
  if (d.isDeleted === true) return "deleted";
  return str(d.status).toLowerCase() || "approved";
}

export function toVideoRow(collection: VideoCollection, id: string, d: Record<string, unknown>): VideoRow {
  return {
    id,
    collection,
    caption: str(d.caption),
    username: str(d.username),
    thumbnail: str(d.thumbnail),
    videoUrl: str(d.videoUrl),
    status: effectiveStatus(d),
    isBoosted: d.isBoosted === true,
    providerId: str(d.serviceProviderId),
    uploaderId: pickUploaderId(d),
    createdAtMs: toMillis(d.createdAt),
  };
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)));
const optDay = z.preprocess((v) => (v === "" ? undefined : v), day.optional()).catch(undefined);

export const videoParamsSchema = z.object({
  statut: z.enum(["all", ...VIDEO_STATUSES]).catch("all"),
  type: z.enum(["all", "glowee", "glower"]).catch("all"),
  priorite: z.enum(["all", "boost", "normal"]).catch("all"),
  du: optDay,
  au: optDay,
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type VideoParams = z.output<typeof videoParamsSchema>;

export function parseVideoParams(sp: Record<string, string | string[] | undefined>): VideoParams {
  const flat = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return videoParamsSchema.parse(flat);
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DAY_MS = 86_400_000;

export function filterVideos(rows: VideoRow[], p: VideoParams): VideoRow[] {
  const q = norm(p.q);
  const from = p.du ? Date.parse(p.du) : null; // UTC midnight
  const to = p.au ? Date.parse(p.au) + DAY_MS : null; // inclusive end day
  return rows.filter((r) => {
    if (p.statut !== "all" && r.status !== p.statut) return false;
    if (p.type === "glowee" && r.collection !== "videos") return false;
    if (p.type === "glower" && r.collection !== "customer_videos") return false;
    if (p.priorite === "boost" && !r.isBoosted) return false;
    if (p.priorite === "normal" && r.isBoosted) return false;
    if (from !== null && (r.createdAtMs === null || r.createdAtMs < from)) return false;
    if (to !== null && (r.createdAtMs === null || r.createdAtMs >= to)) return false;
    return !q || norm(`${r.caption} ${r.username}`).includes(q);
  });
}

export const sortVideos = (rows: VideoRow[]) => [...rows].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));

export function pageVideos(rows: VideoRow[], p: VideoParams) {
  return paginate(sortVideos(filterVideos(rows, p)), p.page, VIDEO_PAGE_SIZE);
}

/** Query string for the list, omitting defaults. */
export function videoHref(p: Partial<VideoParams>, base = "/admin/contenu"): string {
  const qs = new URLSearchParams();
  if (p.statut && p.statut !== "all") qs.set("statut", p.statut);
  if (p.type && p.type !== "all") qs.set("type", p.type);
  if (p.priorite && p.priorite !== "all") qs.set("priorite", p.priorite);
  if (p.du) qs.set("du", p.du);
  if (p.au) qs.set("au", p.au);
  if (p.q) qs.set("q", p.q);
  if (p.page && p.page > 1) qs.set("page", String(p.page));
  const s = qs.toString();
  return `${base}${s ? `?${s}` : ""}`;
}

export type VideoStats = { total: number; active: number; suspended: number; deleted: number; glowee: number; glower: number };
