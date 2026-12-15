const EM_DASH = "—";
const DAY_MS = 86_400_000;

export function formatEur(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return EM_DASH;
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);
}

export function formatCount(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return EM_DASH;
  return new Intl.NumberFormat("fr-FR").format(value);
}

/** Relative change vs previous period, e.g. "+12 %"; null when not computable. */
export function formatDelta(current: number | null | undefined, previous: number | null | undefined): string | null {
  if (typeof current !== "number" || typeof previous !== "number" || !Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  return `${pct > 0 ? "+" : ""}${pct} %`;
}

function parisDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Last [days] full days ending yesterday (Europe/Paris), as the gateway requires. */
export function lastDaysRange(days: number, now: Date = new Date()): { from: string; to: string } {
  const to = parisDate(new Date(now.getTime() - DAY_MS));
  const from = parisDate(new Date(new Date(`${to}T12:00:00Z`).getTime() - (days - 1) * DAY_MS));
  return { from, to };
}
