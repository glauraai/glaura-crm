// Full Fresha review history via the public GraphQL query behind the venue
// page's "See all reviews" modal. The venue page itself only ships the 6 most
// recent reviews; the modal pages through the rest 5 at a time.
// The persisted-query hash is Fresha's, captured 2026-12-22. If Fresha rotates
// it the call fails and the caller keeps the page's reviews.

const GRAPHQL_URL = "https://www.fresha.com/graphql";
const REVIEWS_OPERATION = "Location_ReviewsModal_Query";
const REVIEWS_QUERY_HASH = "3e774ef6253e95e43ddff6f5fdc21e72567742bcb09166b5da9482f4d9ad2227";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
const REQUEST_TIMEOUT_MS = 15_000;
/** Fresha serves 5 reviews per page; this bounds a runaway cursor loop. */
const MAX_PAGES = 40;

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

export type FreshaApiReview = { author: string; rating: number | null; text: string; date?: string | null };

type ReviewNode = {
  id?: string;
  rating?: number | null;
  text?: string | null;
  author?: { name?: string | null } | null;
  date?: { iso?: string | null; formattedDateWithTime?: string | null } | null;
};
type ReviewsPage = {
  edges?: Array<{ node?: ReviewNode | null } | null>;
  pageInfo?: { endCursor?: string | null; hasNextPage?: boolean | null };
};

type FetchOptions = { max: number; fetchImpl?: typeof fetch; delayMs?: number };

/** The venue slug from a Fresha venue URL (`/a/<slug>`), or null. */
export function freshaSlug(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)fresha\.com$/.test(parsed.hostname)) return null;
    return parsed.pathname.match(/\/a\/([^/?#]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** ISO date of a review: the explicit iso when present, else the day of "Sat, 19 Dec 2026 at 15:34". */
export function parseFreshaReviewDate(date: ReviewNode["date"]): string | null {
  if (typeof date?.iso === "string" && date.iso) return date.iso;
  const match = date?.formattedDateWithTime?.match(/(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/);
  const month = match ? MONTHS[match[2].toLowerCase()] : undefined;
  if (!match || !month) return null;
  return `${match[3]}-${month}-${match[1].padStart(2, "0")}`;
}

function toReview(node: ReviewNode): FreshaApiReview {
  const author = node.author?.name?.trim();
  return {
    author: author || "Anonyme",
    rating: typeof node.rating === "number" ? node.rating : null,
    text: typeof node.text === "string" ? node.text.trim() : "",
    date: parseFreshaReviewDate(node.date),
  };
}

async function fetchPage(slug: string, after: string | null, fetchImpl: typeof fetch): Promise<ReviewsPage> {
  const variables = {
    slug,
    ratings: [],
    searchText: null,
    serviceIds: [],
    employeeIds: [],
    replyFilter: null,
    ...(after ? { after } : {}),
  };
  const params = new URLSearchParams({
    extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: REVIEWS_QUERY_HASH } }),
    operationName: REVIEWS_OPERATION,
    variables: JSON.stringify(variables),
  });
  const res = await fetchImpl(`${GRAPHQL_URL}?${params}`, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Fresha reviews HTTP ${res.status}`);
  const body = (await res.json()) as { data?: { location?: { reviews?: ReviewsPage } | null }; errors?: unknown };
  const page = body.data?.location?.reviews;
  if (!page) throw new Error(`Fresha reviews query failed: ${JSON.stringify(body.errors ?? "no data").slice(0, 200)}`);
  return page;
}

/**
 * Up to `max` reviews, newest first, verbatim (never re-rated or filtered).
 * Null when not even the first page could be read — the caller then keeps
 * the reviews embedded in the venue page.
 */
export async function fetchFreshaReviews(slug: string, options: FetchOptions): Promise<FreshaApiReview[] | null> {
  const { max, fetchImpl = fetch, delayMs = 400 } = options;
  const seen = new Set<string>();
  let reviews: FreshaApiReview[] = [];
  let after: string | null = null;

  for (let pageIndex = 0; pageIndex < MAX_PAGES && reviews.length < max; pageIndex += 1) {
    let page: ReviewsPage;
    try {
      page = await fetchPage(slug, after, fetchImpl);
    } catch {
      return pageIndex === 0 ? null : reviews;
    }
    const fresh = (page.edges ?? [])
      .map((edge) => edge?.node)
      .filter((node): node is ReviewNode => node != null && typeof node === "object")
      .filter((node) => !node.id || !seen.has(node.id));
    fresh.forEach((node) => node.id && seen.add(node.id));
    reviews = [...reviews, ...fresh.map(toReview)].slice(0, max);

    after = page.pageInfo?.endCursor ?? null;
    if (!page.pageInfo?.hasNextPage || !after) break;
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return reviews;
}

/**
 * The extract with its Fresha reviews replaced by the full API history (up to
 * `max`). Any other source, a zero target, or an API failure returns the
 * extract unchanged, so the page's own reviews still apply.
 */
export async function withFreshaReviews<T extends { reviews?: FreshaApiReview[] | null }>(
  extract: T,
  sourceType: string,
  url: string,
  max: number,
  options: Omit<FetchOptions, "max"> = {},
): Promise<T> {
  if (sourceType !== "fresha" || max <= 0) return extract;
  const slug = freshaSlug(url);
  if (!slug) return extract;
  const reviews = await fetchFreshaReviews(slug, { ...options, max });
  if (!reviews || reviews.length <= (extract.reviews?.length ?? 0)) return extract;
  return { ...extract, reviews };
}
