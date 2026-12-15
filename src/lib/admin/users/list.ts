import "server-only";
import { FieldPath, Timestamp, type DocumentData, type Query, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getDb } from "@/lib/firebase-admin";
import { cached, TAGS, TTL } from "../cache";
import {
  PAGE_SIZE, encodeCursor, isListableCustomer, parseListParams, sortByCreatedDesc, toUserRow, type Cursor, type UserRow,
} from "./list-logic";
import { parseSearch, prefixEnd } from "./search";

const FIELDS = ["name", "email", "phone", "countryCode", "createdAt", "created_at", "creditEuroBalance", "userRole", "isDeleted"] as const;
const FAILED_PRECONDITION = 9;

type Page = { rows: UserRow[]; nextCursor: string | null };
type Raw = QueryDocumentSnapshot<DocumentData>[];

const users = () => getDb().collection("userProfile");
const customers = () => users().where("userRole", "==", 0);

/** Docs -> rows (customers only, no soft-deleted). Short pages are normal: filtering happens after the limit. */
const toRows = (docs: Raw) => docs.filter((d) => isListableCustomer(d.data())).map((d) => toUserRow(d.id, d.data()));

function createdCursor(doc: QueryDocumentSnapshot<DocumentData>): Cursor | null {
  const ts = doc.get("createdAt");
  return ts instanceof Timestamp ? { by: "created", s: ts.seconds, n: ts.nanoseconds, id: doc.id } : null;
}

/** Default listing, newest first. Needs the composite index userRole ASC + createdAt DESC; falls back to document-id order without it. */
async function defaultPage(cursor: Cursor | null): Promise<Page> {
  if (cursor?.by !== "id") {
    try {
      let q: Query = customers().orderBy("createdAt", "desc").select(...FIELDS).limit(PAGE_SIZE);
      if (cursor?.by === "created") q = q.startAfter(new Timestamp(cursor.s, cursor.n), cursor.id);
      const docs = (await q.get()).docs;
      const last = docs.at(-1);
      const next = docs.length === PAGE_SIZE && last ? createdCursor(last) : null;
      return { rows: toRows(docs), nextCursor: next ? encodeCursor(next) : null };
    } catch (err) {
      if ((err as { code?: number }).code !== FAILED_PRECONDITION) throw err;
      console.warn("[admin-utilisateurs] index userRole+createdAt absent, tri par identifiant");
    }
  }
  return idOrderedPage(customers(), cursor?.by === "id" ? cursor.id : null);
}

async function idOrderedPage(base: Query, afterId: string | null): Promise<Page> {
  let q = base.orderBy(FieldPath.documentId()).select(...FIELDS).limit(PAGE_SIZE);
  if (afterId) q = q.startAfter(afterId);
  const docs = (await q.get()).docs;
  const last = docs.at(-1);
  return { rows: sortByCreatedDesc(toRows(docs)), nextCursor: docs.length === PAGE_SIZE && last ? encodeCursor({ by: "id", id: last.id }) : null };
}

async function emailPage(prefix: string, cursor: Cursor | null): Promise<Page> {
  // Single-field range (no userRole equality) so no composite index is needed; role is filtered in memory.
  let q = users().where("email", ">=", prefix).where("email", "<=", prefixEnd(prefix)).orderBy("email").select(...FIELDS).limit(PAGE_SIZE);
  if (cursor?.by === "email") q = q.startAfter(cursor.v);
  const docs = (await q.get()).docs;
  const last = docs.at(-1);
  const lastEmail = last?.get("email");
  return { rows: toRows(docs), nextCursor: docs.length === PAGE_SIZE && typeof lastEmail === "string" ? encodeCursor({ by: "email", v: lastEmail }) : null };
}

/** One range query per candidate, merged. Not paginated: refine the number instead. */
async function phonePage(candidates: string[]): Promise<Page> {
  const snaps = await Promise.all(candidates.map((c) => users().where("phone", ">=", c).where("phone", "<=", prefixEnd(c)).orderBy("phone").select(...FIELDS).limit(PAGE_SIZE).get()));
  const byId = new Map<string, UserRow>();
  for (const row of snaps.flatMap((s) => toRows(s.docs))) byId.set(row.uid, row);
  return { rows: sortByCreatedDesc([...byId.values()]), nextCursor: null };
}

async function fetchUserList(q: string, cursor: Cursor | null) {
  const search = parseSearch(q);
  const page =
    search.kind === "name" ? await idOrderedPage(customers().where("searchParameter", "array-contains", search.value), cursor?.by === "id" ? cursor.id : null)
    : search.kind === "email" ? await emailPage(search.value, cursor)
    : search.kind === "phone" ? await phonePage(search.candidates)
    : await defaultPage(cursor);
  const total = await customers().count().get().then((s) => s.data().count).catch((err) => { console.error("[admin-utilisateurs] comptage impossible", err); return null; });
  return { q, searchKind: search.kind, total, ...page };
}

/** One page (or search) of customers, cached 1 h per query + cursor. */
export async function loadUserList(sp: { q?: string; cursor?: string }) {
  const { q, cursor } = parseListParams(sp);
  const { data, fetchedAt } = await cached(() => fetchUserList(q, cursor), ["users-list", q, JSON.stringify(cursor)], { ttl: TTL.users, tags: [TAGS.users] });
  return { ...data, fetchedAt };
}
