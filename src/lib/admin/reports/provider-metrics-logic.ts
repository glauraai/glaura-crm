// Period presets, sorting and derived columns for the Prestataires tab (port of provider_metrics_*.dart).
import { addDays, daysBetweenInclusive, isIsoDay, parisDay, yesterday } from "./dates";
import type { ProviderMetricsRow } from "./remote-schemas";

export const MAX_PROVIDER_RANGE_DAYS = 366;
export const MIN_PROVIDER_DAY = "2020-01-01";
/** Online (app + website) bookings per page view; below this many views the ratio is noise. */
export const MIN_VIEWS_FOR_CONVERSION = 20;

export type ProviderPeriod = "yesterday" | "last7" | "last30" | "month" | "lastMonth" | "year" | "all" | "custom";
export const PROVIDER_PERIOD_LABELS: Record<ProviderPeriod, string> = {
  yesterday: "Hier", last7: "7 derniers jours", last30: "30 derniers jours", month: "Ce mois-ci", lastMonth: "Mois dernier",
  year: "Cette année", all: "Depuis toujours", custom: "Plage personnalisée",
};

export type ProviderQuery = { allTime: true } | { allTime: false; from: string; to: string };
export type ProviderQueryResult = { ok: true; query: ProviderQuery } | { ok: false; error: string };

/** Every preset ends yesterday (complete Paris days only), as the backend requires. */
export function resolveProviderQuery(period: ProviderPeriod, from: string | undefined, to: string | undefined, now: Date = new Date()): ProviderQueryResult {
  const end = yesterday(now);
  const today = parisDay(now);
  const ok = (f: string, t: string): ProviderQueryResult => ({ ok: true, query: { allTime: false, from: f, to: t } });
  switch (period) {
    case "all": return { ok: true, query: { allTime: true } };
    case "yesterday": return ok(end, end);
    case "last7": return ok(addDays(end, -6), end);
    case "last30": return ok(addDays(end, -29), end);
    case "month": return ok(`${end.slice(0, 7)}-01`, end);
    case "year": return ok(`${end.slice(0, 4)}-01-01`, end);
    case "lastMonth": {
      const firstThisMonth = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(firstThisMonth, -1);
      return ok(`${lastPrev.slice(0, 7)}-01`, lastPrev);
    }
    case "custom": {
      if (!from || !to || !isIsoDay(from) || !isIsoDay(to)) return { ok: false, error: "Choisissez une date de début et une date de fin valides." };
      if (from > to) return { ok: false, error: "La date de début doit précéder la date de fin." };
      if (from < MIN_PROVIDER_DAY) return { ok: false, error: "La plage ne peut pas commencer avant 2020." };
      if (to > end) return { ok: false, error: "Seuls les jours complets sont disponibles (jusqu’à hier)." };
      if (daysBetweenInclusive(from, to) > MAX_PROVIDER_RANGE_DAYS) return { ok: false, error: `Choisissez une plage de ${MAX_PROVIDER_RANGE_DAYS} jours maximum.` };
      return ok(from, to);
    }
  }
}

export const providerQueryParams = (q: ProviderQuery): Record<string, string> => (q.allTime ? { period: "all" } : { from: q.from, to: q.to });

// ---- Derived columns ----
export const avgBasket = (r: ProviderMetricsRow): number | null => (r.validated === 0 ? null : r.gmvEur / r.validated);
export const cancelRate = (r: ProviderMetricsRow): number | null => (r.created === 0 ? null : r.cancelled / r.created);
export const repeatRate = (r: ProviderMetricsRow): number | null => (r.uniqueCustomers === 0 ? null : r.repeatCustomers / r.uniqueCustomers);
export const conversion = (r: ProviderMetricsRow): number | null =>
  r.views === null || r.views < MIN_VIEWS_FOR_CONVERSION ? null : (r.origins.app + r.origins.website) / r.views;

// ---- Sorting / filtering ----
type SortValue = string | number | null;
const SORT_KEYS: Record<string, (r: ProviderMetricsRow) => SortValue> = {
  name: (r) => r.name.toLowerCase(),
  signup: (r) => (r.signupDate ? Date.parse(r.signupDate) || null : null),
  bookings: (r) => r.created,
  gmv: (r) => r.gmvEur,
  basket: avgBasket,
  deposits: (r) => r.depositsEur,
  services: (r) => r.servicesBooked,
  views: (r) => r.views,
  conversion: conversion,
  customers: (r) => r.uniqueCustomers,
  last: (r) => (r.lastBookingAt ? Date.parse(r.lastBookingAt) || null : null),
};
export type ProviderSortKey = keyof typeof SORT_KEYS;
export const isProviderSortKey = (v: string | undefined): v is ProviderSortKey => v !== undefined && Object.hasOwn(SORT_KEYS, v);

export type ProviderTableOptions = { sort?: string; dir: "asc" | "desc"; hideZero: boolean; q?: string };

/** Search (name/email), optional "0 bookings" hiding, then sort (default GMV desc; nulls always last). */
export function visibleProviders(rows: ProviderMetricsRow[], opts: ProviderTableOptions): ProviderMetricsRow[] {
  const term = opts.q?.trim().toLowerCase() ?? "";
  const key = SORT_KEYS[isProviderSortKey(opts.sort) ? opts.sort : "gmv"];
  return rows
    .filter((r) => !opts.hideZero || r.created > 0)
    .filter((r) => term === "" || r.name.toLowerCase().includes(term) || (r.email?.toLowerCase().includes(term) ?? false))
    .map((r) => ({ r, v: key(r) }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? 0 : a.v === null ? 1 : -1;
      const cmp = typeof a.v === "string" ? a.v.localeCompare(b.v as string, "fr") : a.v - (b.v as number);
      return opts.dir === "asc" ? cmp : -cmp;
    })
    .map((x) => x.r);
}

/** Relative change in %, 1 decimal; null when the previous value is missing or zero. */
export function percentChange(current: number, previous: number | null): string | null {
  if (previous === null || previous === 0) return null;
  const c = ((current - previous) / previous) * 100;
  return `${c >= 0 ? "+" : ""}${c.toFixed(1)} %`;
}
export function absoluteChange(current: number, previous: number | null): string | null {
  if (previous === null) return null;
  const c = current - previous;
  return `${c >= 0 ? "+" : ""}${c}`;
}
