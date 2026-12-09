import { describe, expect, it } from "vitest";
import {
  buildDayItems,
  decideCalendarSources,
  isPrivateEvent,
  meetingAnchorId,
  parseAgendaView,
  positionItems,
  timelineDays,
} from "./agenda-timeline";
import { parisTime } from "./availability";
import type { CalendarEvent, DashboardMeeting } from "./calendar-sync";
import type { EventsResult } from "./google-calendar";

const DAY = "2026-12-01";
const at = (h: number, m = 0, day = DAY) => new Date(parisTime(day, h).getTime() + m * 60_000);

function ev(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "e1", summary: "Point équipe", description: null, location: null,
    start: at(14), end: at(14, 30), allDay: false, htmlLink: null, meetUrl: null,
    visibility: null, attendees: [], salonId: null, activityType: null, ...over,
  };
}

function meeting(over: Partial<DashboardMeeting> = {}): DashboardMeeting {
  return {
    key: "gcal:a@x.fr:e1", activityId: null, source: "GOOGLE_CALENDAR", ownerEmail: "a@x.fr", ownerName: "A",
    title: "Point équipe", activityType: null, start: at(14), end: at(14, 30), allDay: false,
    location: null, description: null, meetUrl: null, calendarUrl: null, attendees: [],
    isPrivate: false, salon: null, ...over,
  };
}

describe("decideCalendarSources", () => {
  const ok: EventsResult = { events: [] };
  it("falls back to free/busy only for members whose events fetch errored", () => {
    const map = new Map<string, EventsResult>([
      ["a@x.fr", ok],
      ["admin@x.fr", { error: "events_scope_required" }],
    ]);
    const r = decideCalendarSources(map, ["a@x.fr", "admin@x.fr"]);
    expect(r.busyEmails).toEqual(["admin@x.fr"]);
    expect(r.hasEvents).toBe(true);
    expect(r.needsEventsScope).toBe(false);
  });
  it("flags missing scope only when nobody succeeded", () => {
    const map = new Map<string, EventsResult>([
      ["a@x.fr", { error: "events_scope_required" }],
      ["b@x.fr", { error: "calendar_unavailable" }],
    ]);
    const r = decideCalendarSources(map, ["a@x.fr", "b@x.fr"]);
    expect(r.needsEventsScope).toBe(true);
    expect(r.hasEvents).toBe(false);
    expect(r.busyEmails).toEqual(["a@x.fr", "b@x.fr"]);
  });
  it("treats members absent from the map as errored; no banner for non-scope errors", () => {
    const r = decideCalendarSources(new Map([["a@x.fr", { error: "calendar_unavailable" } as EventsResult]]), ["A@x.fr", "b@x.fr"]);
    expect(r.busyEmails).toEqual(["A@x.fr", "b@x.fr"]);
    expect(r.needsEventsScope).toBe(false);
  });
});

describe("isPrivateEvent", () => {
  it("detects private and confidential", () => {
    expect(isPrivateEvent({ visibility: "private" })).toBe(true);
    expect(isPrivateEvent({ visibility: "confidential" })).toBe(true);
    expect(isPrivateEvent({ visibility: "default" })).toBe(false);
    expect(isPrivateEvent({ visibility: null })).toBe(false);
  });
});

describe("buildDayItems", () => {
  it("masks private events for non-owners on non-selected days", () => {
    const items = buildDayItems({
      day: DAY, selectedDay: "2026-12-02", ownerEmail: "a@x.fr", isSelf: false, events: [ev({ visibility: "private" })], meetings: [],
    });
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Occupé");
    expect(items[0].href).toBeUndefined();
  });
  it("shows private event title to its owner", () => {
    const items = buildDayItems({
      day: DAY, selectedDay: "2026-12-02", ownerEmail: "a@x.fr", isSelf: true, events: [ev({ visibility: "private" })], meetings: [],
    });
    expect(items[0].title).toBe("Point équipe");
  });
  it("excludes all-day events", () => {
    const items = buildDayItems({
      day: DAY, selectedDay: "2026-12-02", ownerEmail: "a@x.fr", isSelf: true, events: [ev({ allDay: true })], meetings: [],
    });
    expect(items).toEqual([]);
  });
  it("uses merged meetings on the selected day with salon name and anchor", () => {
    const m = meeting({
      activityType: "VISIO",
      salon: { id: "s1", name: "Luuvhair", status: "INTERESSE", contactName: null, contactEmail: null, phone: null, address: null, instagram: null, notes: null },
    });
    const items = buildDayItems({ day: DAY, selectedDay: DAY, ownerEmail: "A@x.fr", isSelf: true, events: [], meetings: [m] });
    expect(items[0].title).toBe("Visio · Luuvhair");
    expect(items[0].href).toBe(`#${meetingAnchorId(m.key)}`);
  });
  it("includes CRM-only activities for their owner and ignores other owners", () => {
    const crm = meeting({ key: "crm:act1", source: "CRM", title: "Visite — Salon Z" });
    const other = meeting({ key: "crm:act2", source: "CRM", ownerEmail: "b@x.fr" });
    const items = buildDayItems({ day: DAY, selectedDay: DAY, ownerEmail: "a@x.fr", isSelf: false, events: [], meetings: [crm, other] });
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Visite — Salon Z");
  });
  it("masks private meetings for non-owners", () => {
    const items = buildDayItems({
      day: DAY, selectedDay: DAY, ownerEmail: "a@x.fr", isSelf: false, events: [], meetings: [meeting({ isPrivate: true, title: "Secret" })],
    });
    expect(items[0].title).toBe("Occupé");
  });
});

describe("positionItems", () => {
  it("keeps titles, clips to the window and omits free/busy titles", () => {
    const out = positionItems(
      [{ start: at(14), end: at(15), title: "X", href: "#a" }, { start: at(9), end: at(10) }, { start: at(21), end: at(22) }],
      DAY,
    );
    expect(out).toHaveLength(2);
    expect(out[0].title).toBeUndefined();
    expect(out[1].title).toBe("X");
    expect(out[1].label).toBe("14h00–15h00");
    expect(out[1].href).toBe("#a");
  });
});

describe("parseAgendaView", () => {
  it("defaults to day, week only for 'semaine'", () => {
    expect(parseAgendaView(undefined)).toBe("jour");
    expect(parseAgendaView("x")).toBe("jour");
    expect(parseAgendaView("semaine")).toBe("semaine");
  });
});

describe("timelineDays", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
  it("no timeline for a single person in day view", () => {
    expect(timelineDays({ team: false, view: "jour", days, selectedDay: "2026-12-02" })).toEqual([]);
  });
  it("all working days in week view", () => {
    expect(timelineDays({ team: false, view: "semaine", days, selectedDay: "2026-12-02" })).toEqual(days);
  });
  it("team view always uses the selected day", () => {
    expect(timelineDays({ team: true, view: "semaine", days, selectedDay: "2026-12-02" })).toEqual(["2026-12-02"]);
  });
});
