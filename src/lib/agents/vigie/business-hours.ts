/**
 * Business-hours arithmetic for VIGIE SLAs: Europe/Paris, Monday-Saturday,
 * 09:00-19:00. Sunday is closed. DST-safe because the walk happens on the
 * Paris wall clock and is converted back to an instant at the end.
 */

const TZ = "Europe/Paris";
const OPEN_MIN = 9 * 60;
const CLOSE_MIN = 19 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const PARTS_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Paris wall-clock time of an instant, encoded as a UTC timestamp ("faux UTC"). */
function toWallMs(instant: Date): number {
  const parts = Object.fromEntries(
    PARTS_FORMAT.formatToParts(instant)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function offsetMs(instant: Date): number {
  return toWallMs(instant) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Inverse of toWallMs (business hours never fall in the ambiguous 02-03h window). */
function fromWallMs(wallMs: number): Date {
  const first = wallMs - offsetMs(new Date(wallMs));
  return new Date(wallMs - offsetMs(new Date(first)));
}

function isOpenDay(wallDayStartMs: number): boolean {
  return new Date(wallDayStartMs).getUTCDay() !== 0;
}

function nextOpenDayStart(wallDayStartMs: number): number {
  let next = wallDayStartMs + DAY_MS;
  while (!isOpenDay(next)) next += DAY_MS;
  return next;
}

/** Returns `start` plus `minutes` of business time (Paris, Mon-Sat 09:00-19:00). */
export function addBusinessMinutes(start: Date, minutes: number): Date {
  const total = Math.max(0, Math.floor(minutes));
  if (total === 0) return new Date(start.getTime());

  const wall = toWallMs(start);
  let dayStart = Math.floor(wall / DAY_MS) * DAY_MS;
  let minuteOfDay = Math.floor((wall - dayStart) / 60000);

  if (!isOpenDay(dayStart) || minuteOfDay >= CLOSE_MIN) {
    dayStart = nextOpenDayStart(dayStart);
    minuteOfDay = OPEN_MIN;
  } else if (minuteOfDay < OPEN_MIN) {
    minuteOfDay = OPEN_MIN;
  }

  let remaining = total;
  for (;;) {
    const available = CLOSE_MIN - minuteOfDay;
    if (remaining <= available) {
      return fromWallMs(dayStart + (minuteOfDay + remaining) * 60000);
    }
    remaining -= available;
    dayStart = nextOpenDayStart(dayStart);
    minuteOfDay = OPEN_MIN;
  }
}
