// Pure helpers for the admin customers list.
import { toMillis } from "../providers/list-logic";
import { listParamsSchema } from "./schemas";

export const PAGE_SIZE = 25;

export type UserRow = {
  uid: string;
  name: string;
  email: string;
  phone: string;
  createdAtMs: number | null;
  /** creditEuroBalance when the profile carries one. */
  creditEuros: number | null;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function toUserRow(uid: string, d: Record<string, unknown>): UserRow {
  const credit = typeof d.creditEuroBalance === "number" && Number.isFinite(d.creditEuroBalance) ? d.creditEuroBalance : null;
  return {
    uid,
    name: str(d.name),
    email: str(d.email),
    phone: [str(d.countryCode), str(d.phone)].filter(Boolean).join(" "),
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
    creditEuros: credit,
  };
}

/** Customers only (userRole 0) and never soft-deleted. Used on raw docs since queries cannot always express both. */
export function isListableCustomer(d: Record<string, unknown>): boolean {
  return Number(d.userRole) === 0 && d.isDeleted !== true;
}

export function sortByCreatedDesc(rows: UserRow[]): UserRow[] {
  return [...rows].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
}

export type Cursor =
  | { by: "created"; s: number; n: number; id: string }
  | { by: "id"; id: string }
  | { by: "email"; v: string };

export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");

export function decodeCursor(raw: string): Cursor | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Record<string, unknown>;
    if (c.by === "created" && Number.isInteger(c.s) && Number.isInteger(c.n) && typeof c.id === "string" && c.id) return { by: "created", s: c.s as number, n: c.n as number, id: c.id };
    if (c.by === "id" && typeof c.id === "string" && c.id) return { by: "id", id: c.id };
    if (c.by === "email" && typeof c.v === "string") return { by: "email", v: c.v };
  } catch { /* fall through */ }
  return null;
}

export function parseListParams(sp: { q?: string; cursor?: string }) {
  const p = listParamsSchema.parse({ q: sp.q ?? "", cursor: sp.cursor ?? "" });
  return { q: p.q, cursor: decodeCursor(p.cursor) };
}
