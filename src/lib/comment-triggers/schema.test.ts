import { expect, it } from "vitest";
import { parseTriggerForm, splitKeywords } from "./schema";

const form = (o: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries({ name: "Démo", keywords: "demo, Démo", dmText: "Salut", ...o })) fd.set(k, v); return fd; };
it("splits and de-duplicates keywords", () => expect(splitKeywords("a, b\n a ,,c")).toEqual(["a", "b", "c"]));
it("accepts a valid form with defaults", () => {
  const r = parseTriggerForm(form({}));
  expect(r.success && r.data).toMatchObject({ matchMode: "WORD", mediaId: null, publicReplyText: null, enrolOnReply: false });
});
it("rejects missing keywords, too many/long keywords and long texts", () => {
  expect(parseTriggerForm(form({ keywords: " , " })).success).toBe(false);
  expect(parseTriggerForm(form({ keywords: Array.from({ length: 21 }, (_, i) => `k${i}`).join(",") })).success).toBe(false);
  expect(parseTriggerForm(form({ keywords: "x".repeat(41) })).success).toBe(false);
  expect(parseTriggerForm(form({ dmText: "x".repeat(1001) })).success).toBe(false);
  expect(parseTriggerForm(form({ dmText: " " })).success).toBe(false);
  expect(parseTriggerForm(form({ mediaId: "abc" })).success).toBe(false);
});
