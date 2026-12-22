/**
 * Anthropic-first with an OpenAI fallback: the same prompt is retried on
 * OpenAI only when Anthropic itself is unavailable (no credit, auth, rate
 * limit, outage, network). Bad requests and parsing errors are rethrown.
 */

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

const DEFAULT_FALLBACK_MODEL = "gpt-6-luna";
// Reasoning tokens count toward max_output_tokens: a small cap yields no answer.
const MIN_OUTPUT_TOKENS = 2000;
const UNAVAILABLE_STATUSES = new Set([401, 403, 429]);

type LunaRequest = { system: string; user: string; maxOutputTokens: number; timeoutMs?: number };
type LunaUsage = { model: string; inputTokens: number; outputTokens: number };

export function fallbackModel(): string {
  return process.env.CRM_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
}

export function isAnthropicUnavailableError(error: unknown): boolean {
  if (error instanceof TypeError) return error.message === "fetch failed";
  if (error instanceof Anthropic.APIConnectionError) return true;
  if (!(error instanceof Anthropic.APIError)) return false;
  const status: number = error.status ?? 0;
  if (status === 400) return /credit balance/i.test(error.message);
  return UNAVAILABLE_STATUSES.has(status) || status >= 500;
}

export async function withAnthropicFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
  label: string,
): Promise<T> {
  try {
    return await primary();
  } catch (error) {
    if (!process.env.OPENAI_API_KEY?.trim() || !isAnthropicUnavailableError(error)) throw error;
    const reason = (error as Error).message.slice(0, 200);
    console.warn(`[llm] ${label}: Anthropic unavailable (${reason}), falling back to ${fallbackModel()}`);
    return fallback();
  }
}

export function stripJsonCodeFences(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function client(timeoutMs: number | undefined): OpenAI {
  return new OpenAI(timeoutMs ? { timeout: timeoutMs } : {});
}

function requestParams(input: LunaRequest) {
  return {
    model: fallbackModel(),
    instructions: input.system,
    input: input.user,
    max_output_tokens: Math.max(input.maxOutputTokens, MIN_OUTPUT_TOKENS),
    store: false,
  };
}

function usageOf(model: string, usage: { input_tokens?: number; output_tokens?: number } | undefined): LunaUsage {
  return { model, inputTokens: usage?.input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0 };
}

async function createText(
  input: LunaRequest,
  format?: OpenAI.Responses.ResponseFormatTextConfig,
): Promise<LunaUsage & { text: string }> {
  const params = requestParams(input);
  const response = await client(input.timeoutMs).responses.create(
    format ? { ...params, text: { format } } : params,
  );
  const text = response.output_text?.trim();
  if (!text || response.status === "incomplete") {
    throw new Error(`${params.model} returned an empty or truncated answer`);
  }
  return { text, ...usageOf(params.model, response.usage) };
}

export function runLunaText(input: LunaRequest): Promise<LunaUsage & { text: string }> {
  return createText(input);
}

/** Non-strict JSON schema: accepts `.optional()`/`.default()` fields; zod validates the answer. */
export async function runLunaJson<S extends z.ZodType>(
  input: LunaRequest & { schema: S; name: string },
): Promise<LunaUsage & { output: z.infer<S> }> {
  const { text, ...usage } = await createText(input, {
    type: "json_schema",
    name: input.name,
    schema: z.toJSONSchema(input.schema, { io: "input" }),
    strict: false,
  });
  return { output: input.schema.parse(JSON.parse(stripJsonCodeFences(text))), ...usage };
}

export async function runLunaStructured<S extends z.ZodType>(
  input: LunaRequest & { schema: S; name: string },
): Promise<LunaUsage & { output: z.infer<S> }> {
  const params = requestParams(input);
  const response = await client(input.timeoutMs).responses.parse({
    ...params,
    text: { format: zodTextFormat(input.schema, input.name) },
  });
  if (!response.output_parsed) {
    throw new Error(`${params.model} structured output returned nothing`);
  }
  return { output: response.output_parsed as z.infer<S>, ...usageOf(params.model, response.usage) };
}
