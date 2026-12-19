import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ find: vi.fn(), create: vi.fn(), salon: vi.fn() }));
vi.mock("./salon", () => ({ ensureCommenterSalon: m.salon }));
vi.mock("@/lib/db", () => ({ prisma: { commentTrigger: { findMany: m.find }, commentReply: { createMany: m.create } } }));
import { ingestComment } from "./ingest";

const now = new Date("2026-12-13T10:00:00Z");
const trig = (o = {}) => ({ id: "t1", keywords: ["demo"], matchMode: "WORD", mediaId: null, enabledAt: new Date("2026-12-12T00:00:00Z"), ...o });
const comment = (o = {}) => ({ commentId: "c1", mediaId: "m1", text: "DÉMO !", fromId: "u1", fromUsername: "lea", commentedAt: now, ...o });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "true"); m.find.mockResolvedValue([trig()]); m.create.mockResolvedValue({ count: 1 }); m.salon.mockResolvedValue("s1"); });

it("enqueues a matching comment idempotently", async () => {
  expect(await ingestComment(comment(), ["acc"], now)).toEqual({ enqueued: true });
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true, data: [expect.objectContaining({ commentId: "c1", triggerId: "t1", matchedKeyword: "demo" })] }));
  expect(m.salon).toHaveBeenCalledWith("lea", undefined);
});
it("stores the commenter as a salon only once, and never blocks the DM on it", async () => {
  m.create.mockResolvedValue({ count: 0 });
  await ingestComment(comment(), ["acc"], now);
  expect(m.salon).not.toHaveBeenCalled();
  m.create.mockResolvedValue({ count: 1 }); m.salon.mockRejectedValue(new Error("db down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await ingestComment(comment(), ["acc"], now)).toEqual({ enqueued: true });
});
it("does nothing when the global kill switch is off", async () => {
  vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "false");
  expect((await ingestComment(comment(), ["acc"], now)).reason).toBe("disabled");
  expect(m.find).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
});
it("ignores our own comments and stale ones", async () => {
  expect((await ingestComment(comment({ fromId: "acc" }), ["acc"], now)).reason).toBe("own");
  expect((await ingestComment(comment({ commentedAt: new Date("2026-12-01T00:00:00Z") }), ["acc"], now)).reason).toBe("old");
  expect(m.create).not.toHaveBeenCalled();
});
it("skips non-matching text and uses the first matching trigger", async () => {
  expect((await ingestComment(comment({ text: "joli" }), [], now)).reason).toBe("no_match");
  m.find.mockResolvedValue([trig({ id: "a", keywords: ["prix"] }), trig({ id: "b" }), trig({ id: "c" })]);
  await ingestComment(comment(), [], now);
  expect(m.create.mock.calls[0][0].data[0].triggerId).toBe("b");
});
it("honours partial match mode and filters by post in the query", async () => {
  m.find.mockResolvedValue([trig({ matchMode: "PARTIAL" })]);
  expect((await ingestComment(comment({ text: "demonstration" }), [], now)).enqueued).toBe(true);
  expect(m.find.mock.calls[0][0].where).toMatchObject({ enabled: true, OR: [{ mediaId: null }, { mediaId: "m1" }] });
});
it("never fires on comments posted before the trigger was switched on", async () => {
  m.find.mockResolvedValue([trig({ enabledAt: new Date("2026-12-13T09:00:00Z") })]);
  expect((await ingestComment(comment({ commentedAt: new Date("2026-12-13T08:00:00Z") }), [], now)).reason).toBe("no_match");
  m.find.mockResolvedValue([trig({ enabledAt: null })]);
  expect((await ingestComment(comment(), [], now)).reason).toBe("no_match");
  expect(m.create).not.toHaveBeenCalled();
});
