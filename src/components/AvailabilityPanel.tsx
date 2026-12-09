import Link from "next/link";
import { prisma } from "@/lib/db";
import {
  calendarConfigured,
  getBusySlots,
  getCalendarEvents,
  type BusyResult,
  type EventsResult,
} from "@/lib/google-calendar";
import { dayLabel, parisDay, parisTime, timeLabel, workingDays } from "@/lib/availability";
import {
  mergeCalendarAndCrmMeetings,
  type DashboardMeeting,
  type MatchableSalon,
} from "@/lib/calendar-sync";
import { ACTIVITY_LABEL, STATUS_LABEL, STATUS_STYLE } from "@/lib/labels";
import { buildDayItems, decideCalendarSources, meetingAnchorId, parseAgendaView, timelineDays, type AgendaView } from "@/lib/agenda-timeline";
import { AvailabilityRows } from "@/components/AvailabilityRows";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { MeetingReport } from "@/components/MeetingReport";
import { cn } from "@/lib/utils";
import type { ActivityType } from "@/generated/prisma/enums";

const card = "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200";
const DAYS = 5;

function toBusyFromEvents(res: EventsResult | undefined): BusyResult | undefined {
  if (!res) return undefined;
  if ("error" in res) return res;
  return {
    busy: res.events
      .filter((e) => !e.allDay)
      .map((e) => ({ start: e.start, end: e.end })),
  };
}

function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

// 2-way Agenda & Meetings panel for every role:
// - Shows full meeting cards for the selected day (Google Agenda + CRM scheduled VISITE/VISIO/activities),
//   auto-matched to CRM salons with contact phone, address, status, Meet link, attendees & notes.
// - Preserves the 8h-20h availability timeline (gracefully falling back to free/busy if calendar.events
//   scope isn't enabled yet in Google Workspace Admin).
export async function AvailabilityPanel({
  viewerEmail,
  viewerIsAdmin,
  person,
  team,
  day,
  ownerFilter,
  periodFilter,
  view,
  hrefForDay,
  hrefForView,
  hrefForOwner,
}: {
  viewerEmail?: string | null;
  viewerIsAdmin?: boolean;
  person?: { id?: string; email: string; label: string };
  team?: boolean;
  day?: string;
  ownerFilter?: string;
  periodFilter?: string;
  view?: string;
  hrefForDay: (day: string) => string;
  hrefForView?: (view: AgendaView) => string;
  hrefForOwner?: (userId: string) => string;
}) {
  const now = new Date();
  const today = parisDay(now);
  const days = workingDays(now, DAYS);
  const agendaView = parseAgendaView(view);
  const selectedDay = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today;
  const dayStart = parisTime(selectedDay, 0);
  const dayEnd = parisTime(selectedDay, 24);
  const calConfigured = calendarConfigured();

  const members = team
    ? await prisma.user.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: { id: true, email: true, name: true },
      })
    : person
      ? [{ id: person.id ?? "", email: person.email, name: person.label }]
      : [];

  const memberEmails = members.map((m) => m.email).filter(Boolean);
  const memberIds = members.map((m) => m.id).filter(Boolean);

  // Query CRM scheduled activities for the selected day + matchable salons for auto-linking Google events
  const [crmActivitiesRaw, matchableSalonsRaw] = await Promise.all([
    prisma.activity.findMany({
      where: {
        scheduledAt: { gte: dayStart, lt: dayEnd },
        salon: { archivedAt: null },
        ...(team ? {} : memberIds.length ? { OR: [{ userId: { in: memberIds } }, { salon: { assignedToId: { in: memberIds } } }] } : {}),
      },
      include: {
        user: { select: { email: true, name: true } },
        salon: {
          select: {
            id: true,
            name: true,
            status: true,
            contactName: true,
            contactEmail: true,
            phone: true,
            address: true,
            instagram: true,
            notes: true,
            bookingTool: true,
            contacts: { select: { email: true, name: true } },
          },
        },
      },
      orderBy: { scheduledAt: "asc" },
    }),
    prisma.salon.findMany({
      where: {
        archivedAt: null,
        ...(team ? {} : memberIds.length ? { assignedToId: { in: memberIds } } : {}),
      },
      select: {
        id: true,
        name: true,
        status: true,
        contactName: true,
        contactEmail: true,
        phone: true,
        address: true,
        instagram: true,
        notes: true,
        bookingTool: true,
        contacts: { select: { email: true, name: true } },
      },
      take: 1500,
    }),
  ]);

  const salons: MatchableSalon[] = matchableSalonsRaw;
  const salonOptions = salons.map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name, "fr"));

  const rangeDays = timelineDays({ team: Boolean(team), view: agendaView, days, selectedDay });
  let eventsMap = new Map<string, EventsResult>();
  let busyMap = new Map<string, BusyResult>();
  let needsEventsScope = false;
  let hasEvents = false;

  if (calConfigured && memberEmails.length > 0) {
    const timelineStart = rangeDays.length ? parisTime(rangeDays[0], 0) : dayStart;
    const timelineEnd = rangeDays.length ? parisTime(rangeDays[rangeDays.length - 1], 24) : dayEnd;
    const fetchStart = timelineStart < dayStart ? timelineStart : dayStart;
    const fetchEnd = timelineEnd > dayEnd ? timelineEnd : dayEnd;

    eventsMap = await getCalendarEvents(memberEmails, fetchStart, fetchEnd);
    const sources = decideCalendarSources(eventsMap, memberEmails);
    needsEventsScope = sources.needsEventsScope;
    hasEvents = sources.hasEvents;

    // Free/busy only for members whose events fetch failed; everyone else keeps full details.
    if (rangeDays.length > 0 && sources.busyEmails.length > 0) {
      busyMap = await getBusySlots(sources.busyEmails, timelineStart, timelineEnd);
    }
    for (const [email, res] of eventsMap) {
      const b = toBusyFromEvents(res);
      if (b && !("error" in b)) busyMap.set(email, b);
    }
  }

  const viewerLower = viewerEmail?.trim().toLowerCase() ?? "";
  const calendarEntries = members.map((m) => {
    const key = m.email.trim().toLowerCase();
    const res = eventsMap.get(key);
    const allEvents = res && "events" in res ? res.events : [];
    const dayEvents = allEvents.filter((e) => e.end > dayStart && e.start < dayEnd);
    const isSelf = key === viewerLower;
    return {
      ownerEmail: m.email,
      ownerName: m.name ?? m.email,
      maskPrivate: !isSelf,
      events: dayEvents,
    };
  });

  const meetings: DashboardMeeting[] = mergeCalendarAndCrmMeetings({
    calendarEntries,
    crmActivities: crmActivitiesRaw
      .filter((a): a is typeof a & { scheduledAt: Date } => Boolean(a.scheduledAt))
      .map((a) => ({
        id: a.id,
        type: a.type,
        scheduledAt: a.scheduledAt,
        durationMin: a.durationMin,
        notes: a.notes,
        report: a.report,
        calendarEventId: a.calendarEventId,
        calendarEventUrl: a.calendarEventUrl,
        meetUrl: a.meetUrl,
        salon: a.salon,
        ownerEmail: a.user?.email ?? "",
        ownerName: a.user?.name ?? a.user?.email ?? "Équipe",
      })),
    salons,
  });

  const title = team ? "Agenda & rendez-vous de l’équipe" : person?.label ? `Agenda & rendez-vous — ${person.label}` : "Mon agenda & rendez-vous";
  const selectedLabel = dayLabel(selectedDay, today);

  return (
    <section id="agenda" className={cn(card, "mb-6 scroll-mt-4 space-y-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
            <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
              {meetings.length} RDV · {selectedLabel}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {calConfigured && hasEvents
              ? "Synchronisation bidirectionnelle Google Agenda + RDV CRM avec fiches salons et liens Google Meet."
              : calConfigured
                ? "Créneaux Google Agenda (libre/occupé) + RDV planifiés dans le CRM."
                : "RDV planifiés dans le CRM — connectez Google Agenda pour la synchronisation bidirectionnelle."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Jour affiché" className="flex flex-wrap gap-1.5">
            {days.map((d) => (
              <Link
                key={d}
                href={hrefForDay(d)}
                scroll={false}
                aria-current={d === selectedDay ? "date" : undefined}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium",
                  d === selectedDay
                    ? "bg-slate-950 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
                )}
              >
                {dayLabel(d, today)}
              </Link>
            ))}
          </nav>

          {!team && hrefForView && (
            <nav aria-label="Mode d’affichage" className="flex gap-1.5">
              {(["jour", "semaine"] as const).map((v) => (
                <Link
                  key={v}
                  href={hrefForView(v)}
                  scroll={false}
                  aria-current={v === agendaView ? "true" : undefined}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium",
                    v === agendaView
                      ? "bg-slate-950 text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
                  )}
                >
                  {v === "jour" ? "Jour" : "Semaine"}
                </Link>
              ))}
            </nav>
          )}

          <form method="GET" action="/dashboard#agenda" className="flex items-center gap-1.5">
            {ownerFilter && <input type="hidden" name="owner" value={ownerFilter} />}
            {periodFilter && <input type="hidden" name="period" value={periodFilter} />}
            {agendaView === "semaine" && <input type="hidden" name="vue" value="semaine" />}
            <input
              type="date"
              name="dispo"
              defaultValue={selectedDay}
              aria-label="Choisir une date"
              className="h-7 rounded-full border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
            />
            <button
              type="submit"
              className="h-7 rounded-full bg-slate-100 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              Voir
            </button>
          </form>
        </div>
      </div>

      {needsEventsScope && viewerIsAdmin && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <strong>Synchro 2-way Google Agenda :</strong> ajoutez le scope{" "}
          <code className="rounded bg-amber-100 px-1 py-0.5">https://www.googleapis.com/auth/calendar.events</code>{" "}
          au compte de service <code className="rounded bg-amber-100 px-1 py-0.5">glaura-crm-calendar</code> dans Google Workspace Admin pour lire les détails des RDV et créer les événements Visite/Visio automatiquement.
        </p>
      )}

      {/* Visual 8h-20h availability timeline */}
      {calConfigured && members.length > 0 && rangeDays.length > 0 && (
        <div>
          <AvailabilityRows
            rows={(team ? members.map((m) => ({ m, d: selectedDay })) : rangeDays.map((d) => ({ m: members[0], d }))).map(({ m, d }) => {
              const emailKey = m.email.trim().toLowerCase();
              const res = eventsMap.get(emailKey);
              const hasOwnEvents = Boolean(res && "events" in res);
              const anonymousBusy = hasOwnEvents ? [] : (() => {
                const b = busyMap.get(emailKey);
                return b && "busy" in b ? b.busy.map((x) => ({ start: x.start, end: x.end })) : [];
              })();
              const items = [
                ...buildDayItems({
                  day: d,
                  selectedDay,
                  ownerEmail: m.email,
                  isSelf: emailKey === viewerLower,
                  events: res && "events" in res ? res.events : [],
                  meetings,
                }),
                ...anonymousBusy,
              ];
              return {
                key: team ? m.email : d,
                label: team ? (m.name ?? m.email) : dayLabel(d, today),
                day: d,
                result: busyMap.get(emailKey),
                items,
                href: team && m.id && hrefForOwner ? hrefForOwner(m.id) : undefined,
              };
            })}
          />
        </div>
      )}

      {/* Detailed meeting cards for the selected day */}
      <div className="border-t border-slate-100 pt-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Rendez-vous — {selectedLabel} ({meetings.length})
          </h3>
          <span className="text-xs text-slate-400">
            Créez une Visite ou Visio depuis une fiche salon pour l’ajouter ici et sur Google Agenda.
          </span>
        </div>

        {meetings.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-400">
            Aucun rendez-vous prévu pour {selectedLabel.toLowerCase()}.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {meetings.map((m) => (
              <MeetingCard key={m.key} meeting={m} showOwner={Boolean(team)} salonOptions={salonOptions} canReport={Boolean(viewerIsAdmin) || (viewerLower !== "" && m.ownerEmail.trim().toLowerCase() === viewerLower)} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function MeetingCard({ meeting, showOwner, canReport, salonOptions }: { meeting: DashboardMeeting; showOwner: boolean; canReport: boolean; salonOptions: Array<{ id: string; name: string }> }) {
  const reportable = canReport && !meeting.masked && Boolean(meeting.activityId || meeting.calendarEventId);
  const timeRange = meeting.allDay ? "Toute la journée" : `${timeLabel(meeting.start)} – ${timeLabel(meeting.end)}`;
  const typeLabel = meeting.activityType
    ? (ACTIVITY_LABEL[meeting.activityType as ActivityType] ?? meeting.activityType)
    : null;

  return (
    <article id={meetingAnchorId(meeting.key)} className="flex scroll-mt-4 flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
              {timeRange}
            </span>
            {typeLabel && (
              <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                {typeLabel}
              </span>
            )}
            <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200">
              {meeting.source === "GOOGLE_CALENDAR" ? "Google Agenda" : "CRM"}
            </span>
          </div>
          {showOwner && (
            <span className="text-xs font-medium text-slate-600">{meeting.ownerName}</span>
          )}
        </div>

        <h4 className="text-sm font-semibold text-slate-950">{meeting.title}</h4>

        {/* Matched CRM Salon Info */}
        {meeting.salon && (
          <div className="space-y-1 rounded-lg border border-rose-100 bg-white p-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href={`/salons/${meeting.salon.id}`}
                className="font-semibold text-rose-700 hover:underline"
              >
                {meeting.salon.name} →
              </Link>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", STATUS_STYLE[meeting.salon.status])}>
                {STATUS_LABEL[meeting.salon.status]}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-600">
              {meeting.salon.contactName && <span>Contact : {meeting.salon.contactName}</span>}
              {meeting.salon.phone && (
                <a href={`tel:${meeting.salon.phone}`} className="font-medium text-slate-800 hover:text-rose-700">
                  {meeting.salon.phone}
                </a>
              )}
              {meeting.salon.contactEmail && <span>{meeting.salon.contactEmail}</span>}
              {meeting.salon.instagram && (
                <a
                  href={`https://www.instagram.com/${meeting.salon.instagram}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-violet-700 hover:underline"
                >
                  @{meeting.salon.instagram}
                </a>
              )}
            </div>
            {meeting.salon.address && (
              <p className="text-slate-600">
                <a
                  href={mapsUrl(meeting.salon.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-rose-700 hover:underline"
                >
                  📍 {meeting.salon.address}
                </a>
              </p>
            )}
            {meeting.salon.notes && (
              <p className="line-clamp-2 text-[11px] text-slate-500">{meeting.salon.notes}</p>
            )}
          </div>
        )}

        {/* Non-salon location / attendees / description */}
        {!meeting.isPrivate && (
          <div className="space-y-1 text-xs text-slate-600">
            {meeting.location && meeting.location !== meeting.salon?.address && (
              <p>
                <a href={mapsUrl(meeting.location)} target="_blank" rel="noreferrer" className="hover:underline">
                  📍 {meeting.location}
                </a>
              </p>
            )}
            {meeting.attendees.length > 0 && (
              <p className="truncate text-[11px] text-slate-500">
                Participants :{" "}
                {meeting.attendees
                  .map((a) => (a.displayName ? `${a.displayName} (${a.email})` : a.email))
                  .join(", ")}
              </p>
            )}
            {meeting.description && (
              <p className="line-clamp-3 whitespace-pre-line text-[11px] text-slate-500">
                {meeting.description}
              </p>
            )}
          </div>
        )}
      </div>

      {reportable && (
        <MeetingReport
          fieldId={meeting.key}
          activityId={meeting.activityId ?? null}
          initialReport={meeting.report ?? ""}
          salonId={meeting.salon?.id ?? null}
          salonOptions={meeting.activityId || meeting.salon ? [] : salonOptions}
          calendarRef={meeting.calendarEventId ? {
            calendarEventId: meeting.calendarEventId,
            ownerEmail: meeting.ownerEmail,
            start: meeting.start.toISOString(),
            end: meeting.end.toISOString(),
            meetUrl: meeting.meetUrl,
            calendarUrl: meeting.calendarUrl,
          } : undefined}
        />
      )}

      {/* Quick actions */}
      {!meeting.isPrivate && (meeting.meetUrl || meeting.calendarUrl || meeting.salon) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5 text-xs">
          {meeting.meetUrl && (
            <a
              href={meeting.meetUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
            >
              Rejoindre Google Meet
            </a>
          )}
          {meeting.meetUrl && (
            <CopyLinkButton
              url={meeting.meetUrl}
              label={`${meeting.meetUrl.replace(/^https?:\/\//, "")} ⧉`}
              className="rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
            />
          )}
          {meeting.calendarUrl && (
            <a
              href={meeting.calendarUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            >
              Google Agenda
            </a>
          )}
          {meeting.salon && meeting.activityId && (
            <Link
              href={`/salons/${meeting.salon.id}?editActivity=${meeting.activityId}#activity-${meeting.activityId}`}
              className="rounded-lg bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            >
              Modifier
            </Link>
          )}
          {meeting.salon && (
            <Link
              href={`/salons/${meeting.salon.id}`}
              className="ml-auto font-semibold text-rose-700 hover:underline"
            >
              Ouvrir la fiche →
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
