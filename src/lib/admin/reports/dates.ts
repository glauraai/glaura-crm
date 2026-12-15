// Europe/Paris calendar-day helpers for the admin reports. Days are "YYYY-MM-DD" strings.
// Flutter used the browser's local time; the CRM always uses Paris so server and gateway agree.

const DAY_MS = 86_400_000;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const parisParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

function partsOf(ms: number) {
  const p = Object.fromEntries(parisParts.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export function isIsoDay(value: string): boolean {
  const m = ISO_DAY.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Paris calendar day of an instant. */
export function parisDay(now: Date | number = new Date()): string {
  return partsOf(typeof now === "number" ? now : now.getTime()).day;
}

export function addDays(day: string, delta: number): string {
  const m = ISO_DAY.exec(day)!;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + delta * DAY_MS).toISOString().slice(0, 10);
}

/** Inclusive number of days between two ISO days (from <= to => >= 1). */
export function daysBetweenInclusive(from: string, to: string): number {
  const a = ISO_DAY.exec(from)!;
  const b = ISO_DAY.exec(to)!;
  return Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / DAY_MS) + 1;
}

/** The instant of 00:00 Paris on [day] (handles the DST changes). */
export function parisMidnight(day: string): Date {
  const m = ISO_DAY.exec(day)!;
  const utcMidnight = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  for (const offsetH of [1, 2]) {
    const candidate = utcMidnight - offsetH * 3_600_000;
    const p = partsOf(candidate);
    if (p.day === day && p.hour === 0) return new Date(candidate);
  }
  return new Date(utcMidnight - 3_600_000);
}

export const yesterday = (now: Date = new Date()) => addDays(parisDay(now), -1);

export type BookingPeriod = "today" | "yesterday" | "week" | "range";
export const MAX_BOOKING_RANGE_DAYS = 31;

export type DayRange = { from: string; to: string };
export type RangeResult = { ok: true; range: DayRange } | { ok: false; error: string };

/** Resolves a bookings-report period to an inclusive Paris day range. Week = last 7 days incl. today (as Flutter). */
export function resolveBookingRange(period: BookingPeriod, from: string | undefined, to: string | undefined, now: Date = new Date()): RangeResult {
  const today = parisDay(now);
  if (period === "today") return { ok: true, range: { from: today, to: today } };
  if (period === "yesterday") return { ok: true, range: { from: addDays(today, -1), to: addDays(today, -1) } };
  if (period === "week") return { ok: true, range: { from: addDays(today, -6), to: today } };
  if (!from || !to || !isIsoDay(from) || !isIsoDay(to)) return { ok: false, error: "Choisissez une date de début et une date de fin valides." };
  if (from > to) return { ok: false, error: "La date de début doit précéder la date de fin." };
  if (to > today) return { ok: false, error: "La plage ne peut pas dépasser aujourd’hui." };
  if (daysBetweenInclusive(from, to) > MAX_BOOKING_RANGE_DAYS) return { ok: false, error: `Choisissez une plage de ${MAX_BOOKING_RANGE_DAYS} jours maximum.` };
  return { ok: true, range: { from, to } };
}

/** [start, end) instants covering the inclusive day range, for `createdAt` queries. */
export function rangeBounds(range: DayRange): { start: Date; end: Date } {
  return { start: parisMidnight(range.from), end: parisMidnight(addDays(range.to, 1)) };
}

export const MAX_ACTIVATION_RANGE_DAYS = 31;

/** Activation presets end today (Paris), like the Flutter page; custom ranges are capped at 31 days. */
export function resolveActivationRange(preset: "1" | "7" | "30" | "custom", from: string | undefined, to: string | undefined, now: Date = new Date()): RangeResult {
  const today = parisDay(now);
  if (preset !== "custom") return { ok: true, range: { from: addDays(today, -(Number(preset) - 1)), to: today } };
  if (!from || !to || !isIsoDay(from) || !isIsoDay(to)) return { ok: false, error: "Choisissez une date de début et une date de fin valides." };
  if (from > to) return { ok: false, error: "La date de début doit précéder la date de fin." };
  if (to > today) return { ok: false, error: "La plage ne peut pas dépasser aujourd’hui." };
  if (daysBetweenInclusive(from, to) > MAX_ACTIVATION_RANGE_DAYS) return { ok: false, error: `Choisissez une plage de ${MAX_ACTIVATION_RANGE_DAYS} jours maximum.` };
  return { ok: true, range: { from, to } };
}
