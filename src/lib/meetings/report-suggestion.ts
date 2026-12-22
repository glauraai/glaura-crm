import { z } from "zod";
import type { OpportunityStage } from "@/generated/prisma/enums";
import { OPPORTUNITY_STAGE_ORDER } from "@/lib/pipeline/stages";

export type ReportSuggestion = {
  stage: OpportunityStage;
  lossReason?: string;
  nextTask: { title: string; dueInDays: number } | null;
  summary: string;
};

const MAX_DUE_DAYS = 60;

export const reportSuggestionSchema = z.object({
  stage: z.enum(OPPORTUNITY_STAGE_ORDER as [OpportunityStage, ...OpportunityStage[]]),
  lossReason: z.string().optional().nullable(),
  nextTask: z
    .object({ title: z.string().trim().min(1).max(160), dueInDays: z.number() })
    .nullable()
    .optional(),
  summary: z.string().trim().max(600),
});

/** Validates the model output; returns null when it cannot be trusted. */
export function parseReportSuggestion(raw: unknown): ReportSuggestion | null {
  const parsed = reportSuggestionSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { stage, lossReason, nextTask, summary } = parsed.data;
  const reason = lossReason?.trim();
  if (stage === "PERDU" && !reason) return null;
  return {
    stage,
    lossReason: stage === "PERDU" ? reason : undefined,
    nextTask: nextTask
      ? { title: nextTask.title, dueInDays: Math.min(MAX_DUE_DAYS, Math.max(0, Math.round(nextTask.dueInDays))) }
      : null,
    summary,
  };
}

export const REPORT_SYSTEM_PROMPT = `Tu assistes un commercial Glaura (logiciel de réservation pour salons de beauté) après un rendez-vous.
À partir du compte rendu, propose la suite. Réponds uniquement avec un JSON:
{"stage": "<étape>", "lossReason": "<motif, uniquement si PERDU>", "nextTask": {"title": "<action courte>", "dueInDays": <0-60>} ou null, "summary": "<résumé en une phrase>"}
Étapes possibles: ${OPPORTUNITY_STAGE_ORDER.join(", ")}.
Choisis l'étape la plus pertinente après ce rendez-vous (ex: R1_EFFECTUE, A_RELANCER, DEVIS_ENVOYE, PERDU). PERDU exige un motif. Rédige en français.`;
