// Pure helpers for the admin providers list (no I/O, unit-tested).

export const PAGE_SIZE = 25;
export type StatusFilter = "all" | "active" | "inactive";

export type ProviderRow = {
  uid: string;
  companyName: string;
  name: string;
  email: string;
  phone: string;
  countryCode: string;
  localPhone: string;
  profileImg: string;
  billingExempt: boolean;
  hasPendingPlanChange: boolean;
  address: string;
  slug: string;
  active: boolean;
  planLabel: string;
  stripeStatus: string;
  createdAtMs: number | null;
};

/**
 * Same definition as the dashboard counts and the Flutter admin: a provider is
 * inactive only when BOTH `enable` and `isActive` are explicitly false.
 */
export function isProviderActive(p: { enable?: unknown; isActive?: unknown }): boolean {
  return !(p.enable === false && p.isActive === false);
}

/** Firestore Timestamp | Date | epoch (s or ms) | ISO string -> epoch ms. */
export function toMillis(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? (v < 1e11 ? v * 1000 : v) : null;
  if (typeof v === "string") { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  if (v instanceof Date) return v.getTime();
  const o = v as { toMillis?: () => number; _seconds?: number; seconds?: number };
  if (typeof o.toMillis === "function") return o.toMillis();
  const s = o._seconds ?? o.seconds;
  return typeof s === "number" ? s * 1000 : null;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function toProviderRow(uid: string, d: Record<string, unknown>): ProviderRow {
  return {
    uid,
    companyName: str(d.companyName),
    name: str(d.name),
    email: str(d.email),
    phone: [str(d.countryCode), str(d.phone)].filter(Boolean).join(" "),
    countryCode: str(d.countryCode),
    localPhone: str(d.phone),
    profileImg: /^https:\/\//i.test(str(d.profileImg)) ? str(d.profileImg) : "",
    billingExempt: d.billingExempt === true,
    hasPendingPlanChange: Boolean(d.pendingPlanChange),
    address: str(d.address),
    slug: str(d.companyUserName),
    active: isProviderActive(d),
    planLabel: str(d.subscriptionPlanName) || str(d.subscriptionPlanCode),
    stripeStatus: str(d.stripeSubscriptionStatus),
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
  };
}

export function normalizeSearch(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function filterProviders(rows: ProviderRow[], opts: { status: StatusFilter; q: string }): ProviderRow[] {
  const q = normalizeSearch(opts.q);
  return rows.filter((r) => {
    if (opts.status === "active" && !r.active) return false;
    if (opts.status === "inactive" && r.active) return false;
    if (!q) return true;
    return normalizeSearch([r.companyName, r.name, r.email, r.slug, r.phone].join(" ")).includes(q);
  });
}

export function sortByCreatedDesc(rows: ProviderRow[]): ProviderRow[] {
  return [...rows].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
}

export function summarize(rows: ProviderRow[]) {
  const active = rows.filter((r) => r.active).length;
  return { total: rows.length, active, inactive: rows.length - active };
}

export function paginate<T>(items: T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  return { items: items.slice((current - 1) * size, current * size), page: current, pageCount, total: items.length };
}

export function parseListParams(sp: { statut?: string; q?: string; page?: string }) {
  const status: StatusFilter = sp.statut === "active" || sp.statut === "inactive" ? sp.statut : "all";
  return { status, q: (sp.q ?? "").slice(0, 100), page: Number.parseInt(sp.page ?? "1", 10) || 1 };
}
