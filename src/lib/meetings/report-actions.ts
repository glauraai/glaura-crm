"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isManagerOrAdmin, requireMember } from "@/lib/access";
import { checkUserAiBudget, runCachedHaikuJson } from "@/lib/agents/llm";
import { moveOpportunityStage } from "@/lib/pipeline/actions";
import { OPPORTUNITY_STAGE_ORDER, STAGE_META_MAP } from "@/lib/pipeline/stages";
import { parisDateInput, parisDeadline } from "@/lib/crm-format";
import { REPORT_SYSTEM_PROMPT, parseReportSuggestion, reportSuggestionSchema } from "./report-suggestion";
import type { OpportunityStage } from "@/generated/prisma/enums";

export type ReportDraft = {
  stage: OpportunityStage | "";
  lossReason: string;
  taskTitle: string;
  dueDate: string;
  summary: string;
};

export type AnalyzeResult = {
  draft: ReportDraft;
  opportunityStage: OpportunityStage | null;
  notice?: string;
};

export type CalendarMeetingRef = {
  calendarEventId: string;
  ownerEmail: string;
  start: string;
  end: string;
  meetUrl: string | null;
  calendarUrl: string | null;
};

async function loadMeeting(activityId: string) {
  const user = await requireMember();
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: { id: true, type: true, userId: true, salonId: true, opportunityId: true, salon: { select: { name: true, assignedToId: true } } },
  });
  if (!activity) throw new Error("Rendez-vous introuvable.");
  if (!isManagerOrAdmin(user) && activity.userId !== user.id) throw new Error("Réservé au commercial du rendez-vous.");
  return { user, activity };
}

function findOpportunity(activity: { opportunityId: string | null; salonId: string }) {
  return prisma.opportunity.findFirst({
    where: activity.opportunityId ? { id: activity.opportunityId } : { salonId: activity.salonId },
    orderBy: { createdAt: "desc" },
    select: { id: true, stage: true },
  });
}

function dateInDays(days: number): string {
  return parisDateInput(new Date(Date.now() + days * 86_400_000));
}

/**
 * Links a Google Agenda event to a CRM activity so it can carry a report.
 * Idempotent per event: returns the existing activity when there is one.
 */
export async function ensureMeetingActivity(ref: CalendarMeetingRef, salonId: string): Promise<string> {
  const user = await requireMember();
  const input = z
    .object({
      calendarEventId: z.string().min(1).max(1024),
      ownerEmail: z.string().trim().toLowerCase(),
      start: z.coerce.date(),
      end: z.coerce.date(),
      meetUrl: z.string().url().nullable(),
      calendarUrl: z.string().url().nullable(),
    })
    .parse(ref);
  const manager = isManagerOrAdmin(user);
  if (!manager && input.ownerEmail !== (user.email ?? "").toLowerCase()) throw new Error("Réservé au commercial du rendez-vous.");

  const existing = await prisma.activity.findFirst({ where: { calendarEventId: input.calendarEventId }, select: { id: true } });
  if (existing) return existing.id;

  const salon = await prisma.salon.findFirst({
    where: { id: z.string().min(1).parse(salonId), archivedAt: null, ...(manager ? {} : { assignedToId: user.id }) },
    select: { id: true },
  });
  if (!salon) throw new Error("Choisissez un de vos salons.");
  const owner = await prisma.user.findFirst({ where: { email: { equals: input.ownerEmail, mode: "insensitive" } }, select: { id: true } });

  const created = await prisma.activity.create({
    data: {
      salonId: salon.id,
      userId: owner?.id ?? user.id,
      type: input.meetUrl ? "VISIO" : "VISITE",
      source: "GOOGLE_CALENDAR",
      scheduledAt: input.start,
      durationMin: Math.max(0, Math.round((input.end.getTime() - input.start.getTime()) / 60_000)),
      calendarEventId: input.calendarEventId,
      calendarEventUrl: input.calendarUrl,
      meetUrl: input.meetUrl,
    },
    select: { id: true },
  });
  return created.id;
}

/** Saves the report, then asks the AI for a suggestion. Never throws on AI failure. */
export async function analyzeMeetingReport(activityId: string, reportText: string): Promise<AnalyzeResult> {
  const report = z.string().trim().min(1, "Compte rendu requis.").max(8000).parse(reportText);
  const { user, activity } = await loadMeeting(activityId);
  await prisma.activity.update({ where: { id: activity.id }, data: { report, reportedAt: new Date() } });
  revalidatePath("/dashboard");

  const opp = await findOpportunity(activity);
  const empty: ReportDraft = { stage: opp?.stage ?? "", lossReason: "", taskTitle: "", dueDate: dateInDays(2), summary: "" };
  const manual = (notice: string): AnalyzeResult => ({ draft: empty, opportunityStage: opp?.stage ?? null, notice });

  try {
    const budget = await checkUserAiBudget(user.id);
    if (!budget.allowed) return manual("Budget IA atteint : complétez la suite manuellement.");
    const { output } = await runCachedHaikuJson({
      systemPrompt: REPORT_SYSTEM_PROMPT,
      userPayload: { salon: activity.salon.name, currentStage: opp?.stage ?? null, report },
      schema: reportSuggestionSchema,
      parse: parseReportSuggestion,
    });
    if (!output) return manual("Suggestion IA inexploitable : complétez la suite manuellement.");
    return {
      opportunityStage: opp?.stage ?? null,
      draft: {
        stage: output.stage,
        lossReason: output.lossReason ?? "",
        taskTitle: output.nextTask?.title ?? "",
        dueDate: dateInDays(output.nextTask?.dueInDays ?? 2),
        summary: output.summary,
      },
    };
  } catch (err) {
    console.error("meeting_report_ai_failed", { activityId, error: err });
    return manual("Suggestion IA indisponible : complétez la suite manuellement.");
  }
}

/** Applies the confirmed draft: stage move (existing logic) and follow-up task. Returns a French status. */
export async function applyMeetingReport(activityId: string, draft: ReportDraft): Promise<string> {
  const { user, activity } = await loadMeeting(activityId);
  const input = z
    .object({
      stage: z.enum(["", ...OPPORTUNITY_STAGE_ORDER] as [string, ...string[]]),
      lossReason: z.string().trim().max(500),
      taskTitle: z.string().trim().max(160),
      dueDate: z.string(),
    })
    .parse(draft);
  const done: string[] = [];

  const opp = await findOpportunity(activity);
  if (!input.stage || input.stage === opp?.stage) {
    // no stage chosen, or unchanged: nothing to move
  } else if (!opp) {
    done.push("aucune opportunité : étape non modifiée");
  } else {
    const fd = new FormData();
    fd.set("opportunityId", opp.id);
    fd.set("stage", input.stage);
    fd.set("lossReason", input.lossReason);
    await moveOpportunityStage(fd);
    done.push(`étape : ${STAGE_META_MAP[input.stage as OpportunityStage].label}`);
  }

  if (input.taskTitle) {
    await prisma.salesTask.create({
      data: {
        title: input.taskTitle,
        context: `Suite du rendez-vous chez ${activity.salon.name}`,
        assignedToId: activity.userId ?? user.id,
        salonId: activity.salonId,
        dueAt: parisDeadline(input.dueDate),
      },
    });
    done.push("tâche créée");
  }

  revalidatePath("/dashboard");
  revalidatePath("/taches");
  return done.length ? `Enregistré (${done.join(", ")}).` : "Rien à appliquer.";
}
