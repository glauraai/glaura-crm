const DASH = "—";

export const eur2 = (v: number | null | undefined): string =>
  typeof v !== "number" || !Number.isFinite(v) ? DASH : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2 }).format(v);

export const percent = (ratio: number | null | undefined, digits = 0): string =>
  typeof ratio !== "number" || !Number.isFinite(ratio) ? DASH : `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(ratio * 100)} %`;

export const decimal1 = (v: number): string => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);

/** "2026-12-14" -> "14/12/2026" (no timezone maths: the value is already a calendar day). */
export function dayFr(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : DASH;
}

/** ISO instant -> "14/12/26" in Paris time. */
export function instantFr(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? DASH : new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "2-digit" }).format(t);
}

export const timeFr = (ms: number | null): string =>
  ms === null ? DASH : new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(ms);

export const dateTimeFr = (iso: string | null | undefined): string => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? DASH : new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(t);
};

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const monthShort = (day: string): string => MONTHS[Number(day.slice(5, 7)) - 1] ?? day;
export const monthLong = (day: string): string => new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(new Date(`${day.slice(0, 7)}-01T12:00:00Z`));
export const dayShort = (day: string): string => `${Number(day.slice(8, 10))} ${monthShort(day)}`;
