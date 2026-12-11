import { describe, expect, it } from "vitest";
import { DEFAULT_IG_OUTBOUND_TEMPLATE, normalizeHandle, planReplyMatches, renderOutboundDm } from "./ig-outbound";

describe("normalizeHandle", () => {
  it.each([
    ["@Foo", "foo"], ["foo", "foo"], ["https://www.instagram.com/Foo.Bar/?hl=fr", "foo.bar"],
    ["instagram.com/foo_1", "foo_1"], ["  @salon.paris ", "salon.paris"],
  ])("accepts %s", (raw, expected) => expect(normalizeHandle(raw)).toBe(expected));
  it.each([null, "", "a b", "https://instagram.com/p/abc", "instagram.com/reel/x", "instagram.com/explore/", "instagram.com/stories/foo", "a".repeat(31), "foo!"])("rejects %s", (raw) => expect(normalizeHandle(raw)).toBeNull());
});

describe("renderOutboundDm", () => {
  it("fills placeholders", () => {
    const t = renderOutboundDm(DEFAULT_IG_OUTBOUND_TEMPLATE, { salon: "Chez Léa", city: "Lyon" });
    expect(t).toContain("Hello Chez Léa");
    expect(t).toContain("salons de Lyon");
    expect(t).not.toMatch(/\{(salon|ville)\}/);
  });
  it("degrades gracefully without city", () => {
    const t = renderOutboundDm(DEFAULT_IG_OUTBOUND_TEMPLATE, { salon: "Chez Léa", city: null });
    expect(t).toContain("On aide les salons à remplir");
    expect(t).not.toContain("{ville}");
  });
  it("stays within 400 chars and has no link", () => {
    expect(DEFAULT_IG_OUTBOUND_TEMPLATE.length).toBeLessThanOrEqual(400);
    expect(DEFAULT_IG_OUTBOUND_TEMPLATE).not.toMatch(/https?:|www\./);
  });
});

describe("planReplyMatches", () => {
  const sentAt = new Date("2026-12-11T10:00:00Z");
  const dm = { id: "d1", handle: "foo", sentAt, prospectId: "p1" };
  const conv = (o: Partial<{ id: string; username: string | null; lastInboundAt: Date | null; salonId: string | null }>) => ({ id: "c1", username: "foo", lastInboundAt: new Date("2026-12-11T12:00:00Z"), salonId: null, ...o });
  it("matches case-insensitively", () => {
    expect(planReplyMatches([dm], [conv({ username: "FOO" })])).toEqual([{ dmId: "d1", prospectId: "p1", conversationId: "c1", repliedAt: new Date("2026-12-11T12:00:00Z"), conversationSalonId: null }]);
  });
  it("ignores replies before sentAt, missing inbound and unknown handles", () => {
    expect(planReplyMatches([dm], [conv({ lastInboundAt: new Date("2026-12-11T09:00:00Z") })])).toEqual([]);
    expect(planReplyMatches([dm], [conv({ lastInboundAt: null })])).toEqual([]);
    expect(planReplyMatches([dm], [conv({ username: "bar" }), conv({ username: null })])).toEqual([]);
  });
});
