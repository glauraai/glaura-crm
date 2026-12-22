import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import { startOfCurrentParisMonth } from "@/lib/pipeline/stages";
import {
  configuredMonthlyBudgetEur,
  configuredMonthlyRunLimit,
  estimateAnthropicCostEur,
  extractUsageCostEur,
  isMonthlyAiBudgetExceeded,
} from "./budget";
import { runLunaJson, runLunaText, stripJsonCodeFences, withAnthropicFallback } from "@/lib/llm/fallback";

export const DEFAULT_SALES_AGENT_MODEL = "claude-haiku-5-5";

export type LlmUsageReport = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costEur: number;
};

export function configuredSalesAgentModel(): string {
  return process.env.CRM_SALES_AGENT_MODEL?.trim() || DEFAULT_SALES_AGENT_MODEL;
}

export { stripJsonCodeFences };

export async function checkUserAiBudget(userId: string | null | undefined): Promise<{
  allowed: boolean;
  spentEur: number;
  budgetEur: number;
  reason?: string;
}> {
  const budgetEur = configuredMonthlyBudgetEur();
  if (!userId) return { allowed: true, spentEur: 0, budgetEur };
  const monthStart = startOfCurrentParisMonth();
  const monthlySuggestions = await prisma.agentSuggestion.findMany({
    where: { assignedToId: userId, createdAt: { gte: monthStart } },
    select: { generationReport: true },
  });
  const spentEur = monthlySuggestions.reduce((sum, s) => sum + extractUsageCostEur(s.generationReport), 0);
  const check = isMonthlyAiBudgetExceeded({
    spentEur,
    runsThisMonth: monthlySuggestions.length,
    budgetEur,
    maxRuns: configuredMonthlyRunLimit(),
  });
  return { allowed: !check.exceeded, spentEur, budgetEur, reason: check.reason };
}

type AgentTextInput = { systemPrompt: string; userContent: string; maxTokens?: number };

function anthropicRequest(input: AgentTextInput) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY manquante.");
  }
  const maxTokens = Math.max(input.maxTokens ?? 1600, 1600);
  return { ...input, apiKey, model: configuredSalesAgentModel(), maxTokens };
}

function lunaUsageReport(usage: { model: string; inputTokens: number; outputTokens: number }): LlmUsageReport {
  const costEur = estimateAnthropicCostEur(usage.model, usage);
  return { ...usage, cacheReadTokens: 0, cacheWriteTokens: 0, costEur };
}

export async function runCachedHaikuText(input: AgentTextInput): Promise<{ text: string; usage: LlmUsageReport }> {
  const request = anthropicRequest(input);
  return withAnthropicFallback(
    () => runAnthropicText(request),
    async () => {
      const { text, ...usage } = await runLunaText({
        system: request.systemPrompt,
        user: request.userContent,
        maxOutputTokens: request.maxTokens,
      });
      return { text, usage: lunaUsageReport(usage) };
    },
    "agent",
  );
}

async function runAnthropicText(input: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userContent: string;
  maxTokens: number;
}): Promise<{ text: string; usage: LlmUsageReport }> {
  const { model } = input;
  const client = new Anthropic({ apiKey: input.apiKey });
  const msg = await client.messages.create({
    model,
    // claude-haiku-5-5 allocates adaptive thinking tokens out of max_tokens; keep >= 1600 to prevent truncated JSON.
    max_tokens: input.maxTokens,
    system: [{ type: "text", text: input.systemPrompt, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: input.userContent }],
  });

  const textBlock = msg.content.find((c) => c.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("Réponse IA vide.");
  }

  const rawUsage = msg.usage as unknown as Record<string, number | undefined>;
  const inputTokens = rawUsage.input_tokens ?? 0;
  const outputTokens = rawUsage.output_tokens ?? 0;
  const cacheReadTokens = rawUsage.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = rawUsage.cache_creation_input_tokens ?? 0;
  const costEur = estimateAnthropicCostEur(model, {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
  });

  return {
    text: textBlock.text.trim(),
    usage: { model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costEur },
  };
}

export async function runCachedHaikuJson<T>(input: {
  systemPrompt: string;
  userPayload: unknown;
  parse: (raw: unknown) => T;
  /** Sent to the fallback model, which does not follow the prompt's JSON shape on its own. */
  schema?: z.ZodType;
  maxTokens?: number;
}): Promise<{ output: T; usage: LlmUsageReport }> {
  const textInput = {
    systemPrompt: input.systemPrompt,
    userContent: typeof input.userPayload === "string" ? input.userPayload : JSON.stringify(input.userPayload),
    maxTokens: input.maxTokens ?? 1200,
  };
  const parseText = ({ text, usage }: { text: string; usage: LlmUsageReport }) => ({
    output: input.parse(JSON.parse(stripJsonCodeFences(text))),
    usage,
  });
  const { schema } = input;
  if (!schema) return parseText(await runCachedHaikuText(textInput));

  const request = anthropicRequest(textInput);
  return withAnthropicFallback(
    async () => parseText(await runAnthropicText(request)),
    async () => {
      const { output, ...usage } = await runLunaJson({
        system: request.systemPrompt,
        user: request.userContent,
        schema,
        name: "agent_output",
        maxOutputTokens: request.maxTokens,
      });
      return { output: input.parse(output), usage: lunaUsageReport(usage) };
    },
    "agent",
  );
}
