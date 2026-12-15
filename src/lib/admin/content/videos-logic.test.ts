import { describe, expect, it } from "vitest";
import { toQueryRow, parsePage } from "./queries-logic";
import { boostSchema, deleteVideoSchema, suspendSchema } from "./schemas";
import { effectiveStatus, filterVideos, pageVideos, parseVideoParams, pickUploaderId, toVideoRow, videoHref, type VideoRow } from "./videos-logic";

const row = (o: Partial<VideoRow>): VideoRow => ({ id: "v", collection: "videos", caption: "", username: "", thumbnail: "", videoUrl: "", status: "approved", isBoosted: false, providerId: "", uploaderId: "", createdAtMs: 1_700_000_000_000, ...o });
const params = (sp: Record<string, string> = {}) => parseVideoParams(sp);

describe("toVideoRow", () => {
  it("defaults a missing status to approved and reads soft deletes as deleted", () => {
    expect(effectiveStatus({})).toBe("approved");
    expect(effectiveStatus({ status: "Suspended" })).toBe("suspended");
    expect(effectiveStatus({ status: "approved", isDeleted: true })).toBe("deleted");
  });
  it("maps fields and the uploader fallback chain", () => {
    expect(pickUploaderId({ userId: "u2", ownerId: "o" })).toBe("u2");
    const r = toVideoRow("customer_videos", "c1", { caption: " Hi ", isBoosted: true, serviceProviderId: "p1", createdAt: "2024-01-01T00:00:00Z" });
    expect(r).toMatchObject({ id: "c1", collection: "customer_videos", caption: "Hi", isBoosted: true, providerId: "p1", uploaderId: "p1", createdAtMs: Date.parse("2024-01-01T00:00:00Z") });
  });
});

describe("parseVideoParams", () => {
  it("falls back to defaults on invalid input", () => {
    expect(params({ statut: "bogus", type: "x", priorite: "y", du: "nope", page: "-3", q: "  a " })).toMatchObject({ statut: "all", type: "all", priorite: "all", du: undefined, page: 1, q: "a" });
  });
  it("accepts valid input and array params", () => {
    expect(parseVideoParams({ statut: ["suspended", "x"], du: "2024-02-01", page: "3" })).toMatchObject({ statut: "suspended", du: "2024-02-01", page: 3 });
  });
});

describe("filterVideos", () => {
  const rows = [
    row({ id: "a", status: "suspended", caption: "Balayage été" }),
    row({ id: "b", collection: "customer_videos", isBoosted: true, username: "Zoé" }),
    row({ id: "c", createdAtMs: Date.parse("2024-03-10T12:00:00Z") }),
    row({ id: "d", createdAtMs: null }),
  ];
  const ids = (p: Record<string, string>) => filterVideos(rows, params(p)).map((r) => r.id);
  it("filters by status, type and priority", () => {
    expect(ids({ statut: "suspended" })).toEqual(["a"]);
    expect(ids({ type: "glower" })).toEqual(["b"]);
    expect(ids({ type: "glowee" })).toEqual(["a", "c", "d"]);
    expect(ids({ priorite: "boost" })).toEqual(["b"]);
    expect(ids({ priorite: "normal" })).toEqual(["a", "c", "d"]);
  });
  it("filters by inclusive date range and drops undated docs", () => {
    expect(ids({ du: "2024-03-10", au: "2024-03-10" })).toEqual(["c"]);
    expect(ids({ du: "2024-03-11" })).toEqual([]);
  });
  it("searches accent-insensitively in caption and username", () => {
    expect(ids({ q: "ete" })).toEqual(["a"]);
    expect(ids({ q: "zoe" })).toEqual(["b"]);
  });
  it("sorts newest first and paginates", () => {
    const many = Array.from({ length: 45 }, (_, i) => row({ id: `v${i}`, createdAtMs: 1_000_000_000_000 + i }));
    const p = pageVideos(many, params({ page: "3" }));
    expect(p).toMatchObject({ page: 3, pageCount: 3, total: 45 });
    expect(p.items).toHaveLength(5);
    expect(pageVideos(many, params()).items[0].id).toBe("v44");
  });
  it("builds hrefs without defaults", () => {
    expect(videoHref({ ...params({ statut: "suspended", q: "a" }), page: 2 })).toBe("/admin/contenu?statut=suspended&q=a&page=2");
    expect(videoHref(params())).toBe("/admin/contenu");
  });
});

describe("schemas", () => {
  const base = { collection: "videos", videoId: "abc" };
  it("validates collection and id", () => {
    expect(boostSchema.parse({ ...base, boost: "true" }).boost).toBe(true);
    expect(suspendSchema.parse({ ...base, suspend: "false" }).suspend).toBe(false);
    expect(boostSchema.safeParse({ collection: "users", videoId: "a", boost: "true" }).success).toBe(false);
    expect(boostSchema.safeParse({ ...base, videoId: "a/b", boost: "true" }).success).toBe(false);
  });
  it("requires the delete confirmation", () => {
    expect(deleteVideoSchema.safeParse(base).success).toBe(false);
    expect(deleteVideoSchema.safeParse({ ...base, confirm: "on" }).success).toBe(true);
  });
});

describe("queries", () => {
  it("maps a Queries doc and clamps pages", () => {
    expect(toQueryRow("q", { name: "A", whatsapp: 33612, timestamp: 1_700_000_000_000 })).toMatchObject({ name: "A", whatsapp: "33612", timestampMs: 1_700_000_000_000 });
    expect(parsePage("0")).toBe(1);
    expect(parsePage("4")).toBe(4);
  });
});
