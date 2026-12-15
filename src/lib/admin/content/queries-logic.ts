import { toMillis } from "../providers/list-logic";

export const QUERY_PAGE_SIZE = 25;

export type QueryRow = { id: string; name: string; email: string; whatsapp: string; platform: string; type: string; timestampMs: number | null };

const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** `Queries` doc (salon contact requests); fields as read by the Flutter SP Queries page. */
export function toQueryRow(id: string, d: Record<string, unknown>): QueryRow {
  return { id, name: str(d.name), email: str(d.email), whatsapp: str(d.whatsapp), platform: str(d.platform), type: str(d.type), timestampMs: toMillis(d.timestamp) };
}

export const parsePage = (v: string | string[] | undefined): number => {
  const n = Number.parseInt(Array.isArray(v) ? (v[0] ?? "1") : (v ?? "1"), 10);
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
};
