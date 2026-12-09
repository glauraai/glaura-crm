import { DAY_END_HOUR, DAY_START_HOUR, parisTime, timeLabel } from "@/lib/availability";
import { isPrivateEvent } from "@/lib/agenda-timeline";
import { canonicalizePhone } from "@/lib/phone";
import { ACTIVITY_LABEL, BOOKING_LABEL } from "@/lib/labels";
import type { ActivityType, BookingTool, SalonStatus } from "@/generated/prisma/enums";

export type DaySlot = {
  id: string;
  startIso: string;
  endIso: string;
  startLabel: string;
  endLabel: string;
  title: string;
  allDay: boolean;
  leftPct: number;
  widthPct: number;
};

export type CalendarAttendee = {
  email: string;
  displayName?: string | null;
  responseStatus?: string | null;
  self?: boolean;
};

export type CalendarEvent = {
  id: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  htmlLink: string | null;
  meetUrl: string | null;
  visibility: string | null;
  attendees: CalendarAttendee[];
  salonId: string | null;
  activityType: string | null;
};

export type MatchableSalon = {
  id: string;
  name: string;
  status: SalonStatus;
  contactName: string | null;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  instagram: string | null;
  notes: string | null;
  bookingTool?: BookingTool | null;
  contacts?: Array<{ email: string | null; name?: string | null }>;
};

export type DashboardMeeting = {
  key: string;
  source: "GOOGLE_CALENDAR" | "CRM";
  ownerEmail: string;
  ownerName: string;
  title: string;
  activityType: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  description: string | null;
  meetUrl: string | null;
  calendarUrl: string | null;
  attendees: CalendarAttendee[];
  isPrivate: boolean;
  salon: MatchableSalon | null;
  /** Busy block hiding someone else's private event. */
  masked?: boolean;
  /** Google event id, so a report can create the CRM activity on first save. */
  calendarEventId?: string | null;
  /** Linked CRM activity (for the post-meeting report). */
  activityId?: string | null;
  report?: string | null;
};

export type CalendarMeetingType = "VISITE" | "VISIO" | "DEMO";

export const CALENDAR_SYNC_ACTIVITY_TYPES = new Set<string>(["VISITE", "VISIO", "DEMO"] satisfies CalendarMeetingType[]);

export function isCalendarMeetingType(type: string): type is CalendarMeetingType {
  return CALENDAR_SYNC_ACTIVITY_TYPES.has(type);
}

/**
 * Parses `YYYY-MM-DD` + `HH:MM` wall-clock time in Europe/Paris (DST-safe) into a UTC Date.
 */
export function parseParisDateTimeInput(dateStr?: string | null, timeStr?: string | null): Date | null {
  const d = (dateStr ?? "").trim();
  const t = (timeStr ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (!/^\d{2}:\d{2}$/.test(t)) return null;
  const [hh, mm] = t.split(":").map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  const baseHour = parisTime(d, hh);
  if (Number.isNaN(baseHour.getTime())) return null;
  return new Date(baseHour.getTime() + mm * 60_000);
}

function normalizeMatchText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const MIN_DURATION_MIN = 15;
const MAX_DURATION_MIN = 480;
const DEFAULT_DURATION_MIN = 45;

function clampDuration(durationMin: number): number {
  return Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, Math.round(durationMin || DEFAULT_DURATION_MIN)));
}

/** VISIO always gets a Meet link, VISITE never; DEMO defaults to remote but can be on-site. */
export function usesGoogleMeet(type: CalendarMeetingType, withMeet?: boolean): boolean {
  if (type === "VISIO") return true;
  if (type === "VISITE") return false;
  return withMeet ?? true;
}

function salonEventSummary(type: CalendarMeetingType, salon: MatchableSalon): string {
  const label = ACTIVITY_LABEL[type as ActivityType] ?? type;
  return `${label} — ${salon.name}`;
}

function salonEventDescription(salon: MatchableSalon, notes: string | null | undefined, crmBaseUrl: string): string {
  const baseUrl = crmBaseUrl.replace(/\/+$/, "");
  return [
    `Salon : ${salon.name}`,
    salon.contactName ? `Contact : ${salon.contactName}` : null,
    salon.phone ? `Téléphone : ${salon.phone}` : null,
    salon.contactEmail ? `Email : ${salon.contactEmail}` : null,
    salon.address ? `Adresse : ${salon.address}` : null,
    salon.instagram ? `Instagram : @${salon.instagram}` : null,
    salon.bookingTool ? `Outil actuel : ${BOOKING_LABEL[salon.bookingTool] ?? salon.bookingTool}` : null,
    notes?.trim() ? `\nNotes :\n${notes.trim()}` : null,
    `\nFiche CRM : ${baseUrl}/salons/${salon.id}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function eventTimes(start: Date, durationMin: number) {
  const end = new Date(start.getTime() + clampDuration(durationMin) * 60_000);
  return {
    start: { dateTime: start.toISOString(), timeZone: "Europe/Paris" },
    end: { dateTime: end.toISOString(), timeZone: "Europe/Paris" },
  };
}

export function buildSalonCalendarEventPayload(input: {
  type: CalendarMeetingType;
  start: Date;
  durationMin: number;
  notes?: string | null;
  inviteSalon: boolean;
  withMeet?: boolean;
  requestId: string;
  crmBaseUrl: string;
  salon: MatchableSalon;
}) {
  const meet = usesGoogleMeet(input.type, input.withMeet);
  const address = input.salon.address?.trim();
  const attendees =
    input.inviteSalon && input.salon.contactEmail?.trim()
      ? [
          {
            email: input.salon.contactEmail.trim(),
            displayName: input.salon.contactName?.trim() || input.salon.name,
          },
        ]
      : undefined;

  return {
    summary: salonEventSummary(input.type, input.salon),
    description: salonEventDescription(input.salon, input.notes, input.crmBaseUrl),
    ...(!meet && address ? { location: address } : {}),
    ...eventTimes(input.start, input.durationMin),
    ...(attendees ? { attendees } : {}),
    ...(meet
      ? {
          conferenceData: {
            createRequest: {
              requestId: input.requestId,
              conferenceSolutionKey: { type: "hangoutsMeet" },
            },
          },
        }
      : {}),
    extendedProperties: {
      private: {
        glauraSource: "glaura-crm",
        glauraSalonId: input.salon.id,
        glauraActivityType: input.type,
      },
    },
  };
}

/**
 * Fields to PATCH on an existing CRM-created event when the rep reschedules it.
 * Leaves Meet, attendees, location and extended properties untouched.
 */
export function buildSalonCalendarEventPatch(input: {
  type: CalendarMeetingType;
  start: Date;
  durationMin: number;
  notes?: string | null;
  crmBaseUrl: string;
  salon: MatchableSalon;
}) {
  return {
    summary: salonEventSummary(input.type, input.salon),
    description: salonEventDescription(input.salon, input.notes, input.crmBaseUrl),
    ...eventTimes(input.start, input.durationMin),
  };
}

/**
 * Matches a Google Calendar event to a CRM salon by:
 * 1) explicit extendedProperties.private.glauraSalonId
 * 2) attendee email matching Salon.contactEmail or Contact.email
 * 3) canonical French phone number in title/description/location
 * 4) normalized salon name (>= 4 chars) in title/description/location
 */
export function matchEventToSalon(event: CalendarEvent, salons: MatchableSalon[]): MatchableSalon | null {
  if (event.salonId) {
    const byId = salons.find((s) => s.id === event.salonId);
    if (byId) return byId;
  }

  const attendeeEmails = new Set(
    event.attendees
      .filter((a) => !a.self && a.email)
      .map((a) => a.email.trim().toLowerCase()),
  );
  if (attendeeEmails.size > 0) {
    for (const s of salons) {
      if (s.contactEmail && attendeeEmails.has(s.contactEmail.trim().toLowerCase())) return s;
      if (s.contacts?.some((c) => c.email && attendeeEmails.has(c.email.trim().toLowerCase()))) return s;
    }
  }

  const haystackRaw = [event.summary, event.description, event.location].filter(Boolean).join(" ");
  if (!haystackRaw.trim()) return null;

  const phoneMatches = haystackRaw.match(/(?:\+33|0033|0)[\s.\-/]*[1-9](?:[\s.\-/]?\d{2}){4}/g) ?? [];
  if (phoneMatches.length > 0) {
    const canonicalCandidates = new Set(phoneMatches.map((p) => canonicalizePhone(p)).filter((p) => p.length >= 9));
    for (const s of salons) {
      if (!s.phone) continue;
      const canon = canonicalizePhone(s.phone);
      if (canon.length >= 9 && canonicalCandidates.has(canon)) return s;
    }
  }

  const haystackNorm = ` ${normalizeMatchText(haystackRaw)} `;
  // Prefer longest matching salon name to avoid short ambiguous collisions.
  let best: { salon: MatchableSalon; len: number } | null = null;
  for (const s of salons) {
    const normName = normalizeMatchText(s.name);
    if (normName.length < 4) continue;
    if (haystackNorm.includes(` ${normName} `) && (!best || normName.length > best.len)) {
      best = { salon: s, len: normName.length };
    }
  }
  return best?.salon ?? null;
}

export function mergeCalendarAndCrmMeetings(input: {
  calendarEntries: Array<{
    ownerEmail: string;
    ownerName: string;
    maskPrivate: boolean;
    events: CalendarEvent[];
  }>;
  crmActivities: Array<{
    id: string;
    type: string;
    scheduledAt: Date;
    durationMin: number | null;
    notes: string | null;
    report?: string | null;
    calendarEventId: string | null;
    calendarEventUrl: string | null;
    meetUrl: string | null;
    salon: MatchableSalon;
    ownerEmail: string;
    ownerName: string;
  }>;
  salons: MatchableSalon[];
}): DashboardMeeting[] {
  const syncedCalendarIds = new Set<string>();
  const crmByEventId = new Map(
    input.crmActivities
      .filter((a) => Boolean(a.calendarEventId))
      .map((a) => [a.calendarEventId!, a]),
  );

  const out: DashboardMeeting[] = [];

  for (const entry of input.calendarEntries) {
    for (const ev of entry.events) {
      syncedCalendarIds.add(ev.id);
      const isPrivate = isPrivateEvent(ev);
      if (isPrivate && entry.maskPrivate) {
        out.push({
          key: `gcal:${entry.ownerEmail}:${ev.id}`,
          activityId: null,
          source: "GOOGLE_CALENDAR",
          ownerEmail: entry.ownerEmail,
          ownerName: entry.ownerName,
          title: "Occupé (privé)",
          activityType: null,
          start: ev.start,
          end: ev.end,
          allDay: ev.allDay,
          location: null,
          description: null,
          meetUrl: null,
          calendarUrl: null,
          attendees: [],
          isPrivate: true,
          salon: null,
          masked: true,
        });
        continue;
      }

      const linkedCrm = crmByEventId.get(ev.id);
      const salon = linkedCrm?.salon ?? matchEventToSalon(ev, input.salons);
      out.push({
        key: `gcal:${entry.ownerEmail}:${ev.id}`,
        source: "GOOGLE_CALENDAR",
        ownerEmail: entry.ownerEmail,
        ownerName: entry.ownerName,
        title: ev.summary || "Rendez-vous",
        activityType: ev.activityType ?? linkedCrm?.type ?? (ev.meetUrl ? "VISIO" : null),
        start: ev.start,
        end: ev.end,
        allDay: ev.allDay,
        location: ev.location ?? (linkedCrm?.type === "VISITE" ? salon?.address ?? null : null),
        description: ev.description ?? linkedCrm?.notes ?? null,
        meetUrl: ev.meetUrl ?? linkedCrm?.meetUrl ?? null,
        calendarUrl: ev.htmlLink ?? linkedCrm?.calendarEventUrl ?? null,
        attendees: ev.attendees.filter((a) => !a.self),
        isPrivate,
        salon,
        calendarEventId: ev.id,
        activityId: linkedCrm?.id ?? null,
        report: linkedCrm?.report ?? null,
      });
    }
  }

  for (const act of input.crmActivities) {
    if (act.calendarEventId && syncedCalendarIds.has(act.calendarEventId)) continue;
    const durationMin = act.durationMin ?? 45;
    const label = ACTIVITY_LABEL[act.type as ActivityType] ?? act.type;
    out.push({
      key: `crm:${act.id}`,
      source: "CRM",
      ownerEmail: act.ownerEmail,
      ownerName: act.ownerName,
      title: `${label} — ${act.salon.name}`,
      activityType: act.type,
      start: act.scheduledAt,
      end: new Date(act.scheduledAt.getTime() + durationMin * 60_000),
      allDay: false,
      location: act.type === "VISITE" ? act.salon.address : null,
      description: act.notes,
      meetUrl: act.meetUrl,
      calendarUrl: act.calendarEventUrl,
      attendees: act.salon.contactEmail ? [{ email: act.salon.contactEmail, displayName: act.salon.contactName }] : [],
      isPrivate: false,
      salon: act.salon,
      activityId: act.id,
      report: act.report ?? null,
    });
  }

  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Projects a timed or all-day event onto a single Paris day's 8h–20h timeline bar. */
export function toDaySlot(
  ev: { id: string; start: Date; end: Date; title: string; allDay?: boolean },
  day: string,
): DaySlot | null {
  const dayStart = parisTime(day, 0).getTime();
  const dayEnd = parisTime(day, 24).getTime();
  if (ev.end.getTime() <= dayStart || ev.start.getTime() >= dayEnd) return null;

  const windowStart = parisTime(day, DAY_START_HOUR).getTime();
  const windowEnd = parisTime(day, DAY_END_HOUR).getTime();
  const span = windowEnd - windowStart;

  const allDay = Boolean(ev.allDay);
  const clippedStart = Math.max(ev.start.getTime(), windowStart);
  const clippedEnd = Math.min(ev.end.getTime(), windowEnd);
  const hasBar = !allDay && clippedEnd > clippedStart;

  return {
    id: ev.id,
    startIso: ev.start.toISOString(),
    endIso: ev.end.toISOString(),
    startLabel: allDay ? "Journée" : timeLabel(ev.start),
    endLabel: allDay ? "" : timeLabel(ev.end),
    title: ev.title || "Occupé",
    allDay,
    leftPct: hasBar ? ((clippedStart - windowStart) / span) * 100 : 0,
    widthPct: hasBar ? Math.max(((clippedEnd - clippedStart) / span) * 100, 1.2) : 0,
  };
}

/** Returns timed slots that overlap `[proposedStart, proposedStart + durationMin)`. Ignores all-day banners. */
export function findSlotConflicts<T extends Pick<DaySlot, "startIso" | "endIso" | "allDay">>(
  proposedStart: Date,
  durationMin: number,
  slots: T[],
): T[] {
  const startMs = proposedStart.getTime();
  const endMs = startMs + Math.max(15, durationMin) * 60_000;
  return slots.filter((slot) => {
    if (slot.allDay) return false;
    const s = new Date(slot.startIso).getTime();
    const e = new Date(slot.endIso).getTime();
    return startMs < e && endMs > s;
  });
}

const CANDIDATE_TIMES = [
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "09:30",
  "10:30",
  "11:30",
  "14:30",
  "15:30",
  "16:30",
  "17:30",
] as const;

/** Suggests up to `maxCount` guaranteed-free Paris HH:MM start times for a meeting on `day`. */
export function suggestFreeTimes(
  day: string,
  durationMin: number,
  slots: Pick<DaySlot, "startIso" | "endIso" | "allDay">[],
  maxCount = 6,
): string[] {
  const free: string[] = [];
  for (const hhmm of CANDIDATE_TIMES) {
    const candidate = parseParisDateTimeInput(day, hhmm);
    if (!candidate) continue;
    if (findSlotConflicts(candidate, durationMin, slots).length === 0) {
      free.push(hhmm);
      if (free.length >= maxCount) break;
    }
  }
  return free.sort();
}
