import { describe, expect, it, vi } from "vitest";
import { fetchFreshaReviews, freshaSlug, parseFreshaReviewDate, withFreshaReviews } from "./fresha-reviews";

const node = (id: string, rating: number, text: string, formatted = "Sat, 19 Dec 2026 at 15:34") => ({
  node: { id, rating, text, author: { name: `Client ${id}` }, date: { formattedDateWithTime: formatted } },
});

const response = (edges: unknown[], endCursor: string | null, hasNextPage: boolean) =>
  new Response(JSON.stringify({ data: { location: { reviews: { edges, pageInfo: { endCursor, hasNextPage } } } } }));

const variablesOf = (call: unknown[]) => JSON.parse(new URL(String(call[0])).searchParams.get("variables") ?? "{}");

describe("freshaSlug", () => {
  it("reads the venue slug from any Fresha venue URL", () => {
    expect(freshaSlug("https://www.fresha.com/en-GB/a/fleur-dheaven-bagneux-33-zpk0ndnw")).toBe("fleur-dheaven-bagneux-33-zpk0ndnw");
    expect(freshaSlug("https://www.fresha.com/a/x-y?pId=1")).toBe("x-y");
    expect(freshaSlug("https://www.fresha.com/a/x-y/booking")).toBe("x-y");
  });

  it("rejects non-Fresha and non-venue URLs", () => {
    expect(freshaSlug("https://www.planity.com/a/x")).toBeNull();
    expect(freshaSlug("https://www.fresha.com/lp/fr/paris")).toBeNull();
    expect(freshaSlug("not a url")).toBeNull();
  });
});

describe("parseFreshaReviewDate", () => {
  it("turns the formatted date into an ISO day", () => {
    expect(parseFreshaReviewDate({ formattedDateWithTime: "Sat, 19 Dec 2026 at 15:34" })).toBe("2026-12-19");
    expect(parseFreshaReviewDate({ formattedDateWithTime: "Mon, 3 Feb 2025 at 9:05 am" })).toBe("2025-02-03");
  });

  it("prefers an explicit iso date and returns null when unreadable", () => {
    expect(parseFreshaReviewDate({ iso: "2026-11-14T12:41:16.137Z" })).toBe("2026-11-14T12:41:16.137Z");
    expect(parseFreshaReviewDate({ formattedDateWithTime: "3 days ago" })).toBeNull();
    expect(parseFreshaReviewDate(null)).toBeNull();
  });
});

describe("fetchFreshaReviews", () => {
  it("follows the cursor until the last page", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response([node("a", 5, " Top "), node("b", 4, "Bien")], "c1", true))
      .mockResolvedValueOnce(response([node("c", 1, "Déçue")], null, false));

    const reviews = await fetchFreshaReviews("slug", { max: 50, fetchImpl, delayMs: 0 });

    expect(reviews).toEqual([
      { author: "Client a", rating: 5, text: "Top", date: "2026-12-19" },
      { author: "Client b", rating: 4, text: "Bien", date: "2026-12-19" },
      { author: "Client c", rating: 1, text: "Déçue", date: "2026-12-19" },
    ]);
    expect(variablesOf(fetchImpl.mock.calls[0])).not.toHaveProperty("after");
    expect(variablesOf(fetchImpl.mock.calls[1])).toMatchObject({ slug: "slug", after: "c1" });
  });

  it("stops at max and skips repeated reviews", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response([node("a", 5, "1"), node("b", 5, "2")], "c1", true))
      .mockResolvedValueOnce(response([node("b", 5, "2"), node("c", 5, "3")], "c2", true));

    const reviews = await fetchFreshaReviews("slug", { max: 3, fetchImpl, delayMs: 0 });

    expect(reviews?.map((r) => r.text)).toEqual(["1", "2", "3"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns null when the first page fails, so the caller keeps the page reviews", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 403 }));
    await expect(fetchFreshaReviews("slug", { max: 50, fetchImpl, delayMs: 0 })).resolves.toBeNull();
  });

  it("keeps what it has when a later page fails", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response([node("a", 5, "1")], "c1", true))
      .mockResolvedValueOnce(new Response(JSON.stringify({ errors: [{ message: "PersistedQueryNotFound" }] })));

    const reviews = await fetchFreshaReviews("slug", { max: 50, fetchImpl, delayMs: 0 });
    expect(reviews?.map((r) => r.text)).toEqual(["1"]);
  });
});

describe("withFreshaReviews", () => {
  const extract = { salon: { name: "X" }, reviews: [{ author: "A", rating: 5, text: "page", date: null }] };
  const url = "https://www.fresha.com/en-GB/a/x-y";
  const twoPages = () => vi.fn()
    .mockResolvedValueOnce(response([node("a", 5, "1"), node("b", 4, "2")], "c1", true))
    .mockResolvedValueOnce(response([node("c", 1, "3")], null, false));

  it("replaces the page reviews with the full API history", async () => {
    const result = await withFreshaReviews(extract, "fresha", url, 50, { fetchImpl: twoPages(), delayMs: 0 });
    expect(result.reviews.map((r) => r.text)).toEqual(["1", "2", "3"]);
    expect(result.salon).toBe(extract.salon);
    expect(extract.reviews).toHaveLength(1);
  });

  it("leaves other sources, zero targets and failed calls untouched", async () => {
    const fetchImpl = twoPages();
    await expect(withFreshaReviews(extract, "planity", url, 50, { fetchImpl })).resolves.toBe(extract);
    await expect(withFreshaReviews(extract, "fresha", url, 0, { fetchImpl })).resolves.toBe(extract);
    expect(fetchImpl).not.toHaveBeenCalled();

    const failing = vi.fn().mockResolvedValue(new Response("", { status: 500 }));
    await expect(withFreshaReviews(extract, "fresha", url, 50, { fetchImpl: failing, delayMs: 0 })).resolves.toBe(extract);
  });
});
