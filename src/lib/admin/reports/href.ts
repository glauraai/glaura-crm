const BASE = "/admin/rapports";

/** Builds a /admin/rapports URL from the given params, dropping empty values. */
export function reportHref(params: Record<string, string | undefined | false>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return s ? `${BASE}?${s}` : BASE;
}
