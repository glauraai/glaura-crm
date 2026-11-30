// Pure helpers turning calendar events / merged meetings / free-busy into timeline blocks (no I/O).
import { DAY_END_HOUR, DAY_START_HOUR, parisTime, timeLabel, type Interval } from "@/lib/availability";
import type { CalendarEvent, DashboardMeeting } from "@/lib/calendar-sync";
import type { EventsResult } from "@/lib/google-calendar";
import { ACTIVITY_LABEL } from "@/lib/labels";
import type { ActivityType } from "@/generated/prisma/enums";

export type TimelineItem = Interval & { title?: string; href?: string };
export type PositionedItem = { left: number; width: number; label: string; title?: string; href?: string };

export type AgendaView = "jour" | "semaine";

/** `vue=semaine` selects the week view; anything else is the day view. */
export function parseAgendaView(vue: string | undefined): AgendaView {
  return vue === "semaine" ? "semaine" : "jour";
}

/** Days shown on the timeline: the week for a single person in week view, none in day view (cards only), the selected day per member in team view. */
export function timelineDays(input: { team: boolean; view: AgendaView; days: string[]; selectedDay: string }): string[] {
  if (input.team) return [input.selectedDay];
  return input.view === "semaine" ? input.days : [];
}

const MASKED_TITLE = "Occupé";

export function isPrivateEvent(ev: Pick<CalendarEvent, "visibility">): boolean {
  return ev.visibility === "private" || ev.visibility === "confidential";
}

/** DOM id of a meeting card; also the target of timeline block links. */
export function meetingAnchorId(key: string): string {
  return `rdv-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

/**
 * Per-member source choice: events for members whose fetch succeeded, free/busy only for the others.
 * The scope banner is only warranted when the scope is missing for everybody.
 */
export function decideCalendarSources(eventsMap: Map<string, EventsResult>, emails: string[]) {
  const results = emails.map((email) => ({ email, res: eventsMap.get(email.trim().toLowerCase()) }));
  const failed = results.filter((r) => !r.res || "error" in r.res);
  const hasEvents = results.some((r) => r.res && "events" in r.res);
  const anyScopeError = results.some((r) => r.res && "error" in r.res && r.res.error === "events_scope_required");
  return {
    busyEmails: failed.map((r) => r.email),
    hasEvents,
    needsEventsScope: anyScopeError && !hasEvents,
  };
}

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function meetingTitle(m: DashboardMeeting, isSelf: boolean): string {
  if (m.isPrivate && !isSelf) return MASKED_TITLE;
  const type = m.activityType ? (ACTIVITY_LABEL[m.activityType as ActivityType] ?? m.activityType) : null;
  return m.salon && type ? `${type} · ${m.salon.name}` : m.title || MASKED_TITLE;
}

/**
 * Titled blocks of one member for one day. The selected day is built from the merged meetings
 * (CRM salon names, CRM-only activities, card anchors); other days use the Google events directly.
 */
export function buildDayItems(input: {
  day: string;
  selectedDay: string;
  ownerEmail: string;
  isSelf: boolean;
  events: CalendarEvent[];
  meetings: DashboardMeeting[];
}): TimelineItem[] {
  const { day, selectedDay, ownerEmail, isSelf } = input;
  if (day === selectedDay) {
    return input.meetings
      .filter((m) => !m.allDay && sameEmail(m.ownerEmail, ownerEmail))
      .map((m) => ({ start: m.start, end: m.end, title: meetingTitle(m, isSelf), href: `#${meetingAnchorId(m.key)}` }));
  }
  const dayStart = parisTime(day, 0);
  const dayEnd = parisTime(day, 24);
  return input.events
    .filter((e) => !e.allDay && e.end > dayStart && e.start < dayEnd)
    .map((e) => ({
      start: e.start,
      end: e.end,
      title: isPrivateEvent(e) && !isSelf ? MASKED_TITLE : e.summary || MASKED_TITLE,
    }));
}

/** Positions items on the 8h–20h track as percentages (clipped, not merged so titles survive). */
export function positionItems(items: TimelineItem[], day: string): PositionedItem[] {
  const windowStart = parisTime(day, DAY_START_HOUR).getTime();
  const windowEnd = parisTime(day, DAY_END_HOUR).getTime();
  const span = windowEnd - windowStart;
  return items
    .map((i) => ({ i, s: Math.max(i.start.getTime(), windowStart), e: Math.min(i.end.getTime(), windowEnd) }))
    .filter((x) => x.e > x.s)
    .sort((a, b) => a.s - b.s)
    .map(({ i, s, e }) => ({
      left: ((s - windowStart) / span) * 100,
      width: ((e - s) / span) * 100,
      label: `${timeLabel(new Date(s))}–${timeLabel(new Date(e))}`,
      title: i.title,
      href: i.href,
    }));
}
