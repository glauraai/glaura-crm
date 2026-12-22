import Anthropic from "@anthropic-ai/sdk";
import { zodTextFormat } from "openai/helpers/zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { estimateAnthropicCostEur } from "@/lib/agents/budget";
import { craftEmailSchema } from "@/lib/agents/craft";
import { echoOutputSchema } from "@/lib/agents/echo";
import { runCachedHaikuJson, runCachedHaikuText } from "@/lib/agents/llm";
import { mentorEvaluationSchema } from "@/lib/agents/mentor";
import { scoutBriefSchema } from "@/lib/agents/scout";
import { sentinelRelanceSchema } from "@/lib/agents/sentinel";
import { reportSuggestionSchema } from "@/lib/meetings/report-suggestion";
import { Output } from "@/lib/instagram-inbox/qualification";
import { SalonExtractSchema } from "@/lib/onboarding/extract";
import { MatchSchema } from "@/lib/onboarding/reels/select";
import {
  fallbackModel,
  isAnthropicUnavailableError,
  runLunaJson,
  runLunaStructured,
  runLunaText,
  withAnthropicFallback,
} from "./fallback";

const openai = vi.hoisted(() => ({ create: vi.fn(), parse: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    responses = openai;
  },
}));

const apiError = (status: number, message: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { message } }, undefined, new Headers());
const creditError = () => apiError(400, "Your credit balance is too low to access the Anthropic API.");

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("CRM_FALLBACK_MODEL", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  openai.create.mockReset();
  openai.parse.mockReset();
});

describe("isAnthropicUnavailableError", () => {
  it.each([401, 403, 429, 500, 503, 529])("is true for status %i", (status) => {
    expect(isAnthropicUnavailableError(apiError(status, "nope"))).toBe(true);
  });

  it("is true for a credit-balance 400 and for connection errors", () => {
    expect(isAnthropicUnavailableError(creditError())).toBe(true);
    expect(isAnthropicUnavailableError(new Anthropic.APIConnectionError({ message: "down" }))).toBe(true);
    expect(isAnthropicUnavailableError(new Anthropic.APIConnectionTimeoutError())).toBe(true);
    expect(isAnthropicUnavailableError(new TypeError("fetch failed"))).toBe(true);
  });

  it("is false for bad requests and parsing errors", () => {
    expect(isAnthropicUnavailableError(apiError(400, "max_tokens: invalid"))).toBe(false);
    expect(isAnthropicUnavailableError(new z.ZodError([]))).toBe(false);
    expect(isAnthropicUnavailableError(new SyntaxError("bad JSON"))).toBe(false);
    expect(isAnthropicUnavailableError(new TypeError("x is not a function"))).toBe(false);
  });
});

describe("withAnthropicFallback", () => {
  it("does not call the fallback when the primary succeeds", async () => {
    const fallback = vi.fn();
    await expect(withAnthropicFallback(async () => "ok", fallback, "t")).resolves.toBe("ok");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("uses the fallback when Anthropic is out of credit", async () => {
    const run = withAnthropicFallback(async () => Promise.reject(creditError()), async () => "luna", "t");
    await expect(run).resolves.toBe("luna");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("falling back to gpt-6-luna"));
  });

  it("rethrows the original error without an OpenAI key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const error = creditError();
    const fallback = vi.fn();
    await expect(withAnthropicFallback(async () => Promise.reject(error), fallback, "t")).rejects.toBe(error);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("rethrows a bad request without calling the fallback", async () => {
    const error = apiError(400, "invalid schema");
    const fallback = vi.fn();
    await expect(withAnthropicFallback(async () => Promise.reject(error), fallback, "t")).rejects.toBe(error);
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe("OpenAI runners", () => {
  it("reads the model from CRM_FALLBACK_MODEL", () => {
    expect(fallbackModel()).toBe("gpt-6-luna");
    vi.stubEnv("CRM_FALLBACK_MODEL", " other ");
    expect(fallbackModel()).toBe("other");
  });

  it("sends the same prompt and returns text with usage", async () => {
    openai.create.mockResolvedValue({ output_text: " salut ", usage: { input_tokens: 10, output_tokens: 5 } });
    await expect(runLunaText({ system: "s", user: "u", maxOutputTokens: 3000 })).resolves.toEqual({
      text: "salut",
      model: "gpt-6-luna",
      inputTokens: 10,
      outputTokens: 5,
    });
    expect(openai.create).toHaveBeenCalledWith({
      model: "gpt-6-luna",
      instructions: "s",
      input: "u",
      max_output_tokens: 3000,
      store: false,
    });
  });

  it("throws on an empty or truncated answer", async () => {
    openai.create.mockResolvedValue({ output_text: "" });
    await expect(runLunaText({ system: "s", user: "u", maxOutputTokens: 1 })).rejects.toThrow();
    openai.create.mockResolvedValue({ output_text: "{", status: "incomplete" });
    await expect(runLunaText({ system: "s", user: "u", maxOutputTokens: 1 })).rejects.toThrow();
  });

  it("returns the parsed structured output", async () => {
    openai.parse.mockResolvedValue({ output_parsed: { matches: [] } });
    const input = { system: "s", user: "u", schema: MatchSchema, name: "m", maxOutputTokens: 100 };
    await expect(runLunaStructured(input)).resolves.toMatchObject({ output: { matches: [] }, model: "gpt-6-luna" });
    openai.parse.mockResolvedValue({ output_parsed: null });
    await expect(runLunaStructured(input)).rejects.toThrow();
  });

  it.each([
    ["SalonExtractSchema", SalonExtractSchema],
    ["MatchSchema", MatchSchema],
    ["qualification Output", Output],
  ])("%s is accepted by OpenAI strict mode", (_name, schema) => {
    expect(() => zodTextFormat(schema, "s")).not.toThrow();
  });
});

describe("fallback pricing", () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

  it("defaults to 0", () => {
    vi.stubEnv("CRM_FALLBACK_INPUT_USD_PER_MTOK", "");
    vi.stubEnv("CRM_FALLBACK_OUTPUT_USD_PER_MTOK", "");
    expect(estimateAnthropicCostEur("gpt-6-luna", usage)).toBe(0);
  });

  it("uses the env prices converted to EUR", () => {
    vi.stubEnv("CRM_FALLBACK_INPUT_USD_PER_MTOK", "2");
    vi.stubEnv("CRM_FALLBACK_OUTPUT_USD_PER_MTOK", "10");
    expect(estimateAnthropicCostEur("gpt-6-luna", usage)).toBe(11.4);
    expect(estimateAnthropicCostEur("claude-haiku-5-5", usage)).toBe(5.7);
  });

  it("ignores negative and non-numeric prices", () => {
    vi.stubEnv("CRM_FALLBACK_INPUT_USD_PER_MTOK", "-1");
    vi.stubEnv("CRM_FALLBACK_OUTPUT_USD_PER_MTOK", "abc");
    expect(estimateAnthropicCostEur("gpt-6-luna", usage)).toBe(0);
  });
});

describe("runCachedHaikuText wiring", () => {
  it("reports the model that actually answered", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.spyOn(Anthropic.Messages.prototype, "create").mockRejectedValue(creditError());
    openai.create.mockResolvedValue({ output_text: "ok", usage: { input_tokens: 3, output_tokens: 2 } });
    await expect(runCachedHaikuText({ systemPrompt: "s", userContent: "u" })).resolves.toEqual({
      text: "ok",
      usage: { model: "gpt-6-luna", inputTokens: 3, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, costEur: 0 },
    });
  });
});

describe("runLunaJson", () => {
  const schema = z.object({ qualification: z.object({ tool: z.string().optional() }) });
  const input = { system: "s", user: "u", schema, name: "n", maxOutputTokens: 3000 };

  it("sends the schema non-strict and validates the answer", async () => {
    openai.create.mockResolvedValue({ output_text: '```json\n{"qualification":{}}\n```' });
    await expect(runLunaJson(input)).resolves.toMatchObject({ output: { qualification: {} }, model: "gpt-6-luna" });
    expect(openai.create.mock.calls[0][0].text).toEqual({
      format: { type: "json_schema", name: "n", schema: z.toJSONSchema(schema, { io: "input" }), strict: false },
    });
  });

  it("rejects an answer with the wrong shape, or a truncated one", async () => {
    openai.create.mockResolvedValue({ output_text: "{}" });
    await expect(runLunaJson(input)).rejects.toBeInstanceOf(z.ZodError);
    openai.create.mockResolvedValue({ output_text: "{", status: "incomplete" });
    await expect(runLunaJson(input)).rejects.toThrow("truncated");
  });

  it.each([
    ["echo", echoOutputSchema],
    ["sentinel", sentinelRelanceSchema],
    ["craft", craftEmailSchema],
    ["scout", scoutBriefSchema],
    ["mentor", mentorEvaluationSchema],
    ["meeting report", reportSuggestionSchema],
  ])("the %s schema converts to JSON Schema", (_name, agentSchema) => {
    expect(z.toJSONSchema(agentSchema, { io: "input" })).toMatchObject({ type: "object" });
  });
});

describe("runCachedHaikuJson wiring", () => {
  it("asks Luna for the schema when Anthropic is out of credit", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.spyOn(Anthropic.Messages.prototype, "create").mockRejectedValue(creditError());
    openai.create.mockResolvedValue({ output_text: '{"a":"b"}', usage: { input_tokens: 3, output_tokens: 2 } });
    const schema = z.object({ a: z.string() });
    const run = runCachedHaikuJson({ systemPrompt: "s", userPayload: { q: 1 }, schema, parse: (raw) => schema.parse(raw) });
    await expect(run).resolves.toEqual({
      output: { a: "b" },
      usage: { model: "gpt-6-luna", inputTokens: 3, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, costEur: 0 },
    });
    expect(openai.create).toHaveBeenCalledTimes(1);
    expect(openai.create.mock.calls[0][0]).toMatchObject({ input: '{"q":1}', text: { format: { type: "json_schema" } } });
  });
});
