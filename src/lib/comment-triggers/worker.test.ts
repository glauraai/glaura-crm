import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  count: vi.fn(), find: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
  seqCreateMany: vi.fn(), inbox: vi.fn(), meta: vi.fn(), store: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: {
  commentReply: { count: m.count, findMany: m.find, findUnique: m.findUnique, update: m.update, updateMany: m.updateMany },
  outreachSequence: { createMany: m.seqCreateMany },
} }));
vi.mock("@/lib/instagram-inbox/client", () => ({ inboxConfig: m.inbox, metaRequest: m.meta }));
vi.mock("@/lib/instagram-inbox/store", () => ({ storeInstagramMessage: m.store }));
import { enrolRepliedCommenters, processCommentReplies } from "./worker";

const now = new Date("2026-12-13T10:00:00Z");
const row = (o = {}, t = {}) => ({ id: "r1", commentId: "cm1", attempts: 0, commentedAt: new Date(now.getTime() - 3600000), commenterUsername: "lea", linkToken: "tok", trigger: { enabled: true, dmText: "Salut {nom} {lien_demo}", publicReplyText: null, ...t }, ...o });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "true"); vi.spyOn(console, "error").mockImplementation(() => {});
  m.count.mockResolvedValue(0); m.find.mockResolvedValue([{ id: "r1" }]); m.updateMany.mockResolvedValue({ count: 1 });
  m.findUnique.mockResolvedValue(row()); m.inbox.mockResolvedValue({ accountId: "acc" });
  m.meta.mockResolvedValue({ recipient_id: "u1", message_id: "mid1" });
});

it("sends a private reply, stores it and marks the row SENT", async () => {
  await processCommentReplies(now);
  expect(m.meta.mock.calls[0][0]).toBe("acc/messages");
  expect(m.meta.mock.calls[0][1].body).toEqual({ recipient: { comment_id: "cm1" }, message: { text: expect.stringContaining("@lea https://crm.glaura.ai/demo/tok") } });
  expect(m.store).toHaveBeenCalledWith("acc", expect.objectContaining({ id: "mid1", participantId: "u1", incoming: false }));
  expect(m.update.mock.calls[0][0].data).toMatchObject({ status: "SENT", conversationId: "acc:u1", attempts: 1 });
});
it("does nothing when the kill switch is off", async () => {
  vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "false");
  await processCommentReplies(now);
  expect(m.find).not.toHaveBeenCalled(); expect(m.meta).not.toHaveBeenCalled();
});
it("leaves rows PENDING over the hourly cap", async () => {
  m.count.mockResolvedValue(700);
  await processCommentReplies(now);
  expect(m.find).not.toHaveBeenCalled(); expect(m.meta).not.toHaveBeenCalled();
});
it("skips comments older than 7 days without sending", async () => {
  m.findUnique.mockResolvedValue(row({ commentedAt: new Date("2026-12-01T00:00:00Z") }));
  await processCommentReplies(now);
  expect(m.meta).not.toHaveBeenCalled();
  expect(m.update.mock.calls[0][0].data).toMatchObject({ status: "SKIPPED" });
});
it("retries a failed send then gives up after 3 attempts", async () => {
  m.meta.mockRejectedValue(new Error("Meta a refusé"));
  await processCommentReplies(now);
  expect(m.update.mock.calls[0][0].data).toMatchObject({ attempts: 1, nextAttemptAt: expect.any(Date) });
  expect(m.update.mock.calls[0][0].data.status).toBeUndefined();
  m.update.mockClear(); m.findUnique.mockResolvedValue(row({ attempts: 2 }));
  await processCommentReplies(now);
  expect(m.update.mock.calls[0][0].data).toMatchObject({ status: "FAILED", attempts: 3 });
});
it("a failing public reply does not fail the DM", async () => {
  m.findUnique.mockResolvedValue(row({}, { publicReplyText: "Merci, check tes DM" }));
  m.meta.mockResolvedValueOnce({ recipient_id: "u1", message_id: "mid1" }).mockRejectedValueOnce(new Error("nope"));
  await processCommentReplies(now);
  expect(m.meta.mock.calls[1][0]).toBe("cm1/replies");
  expect(m.update.mock.calls[0][0].data.status).toBe("SENT");
});
it("skips rows whose trigger was deleted or disabled", async () => {
  m.findUnique.mockResolvedValue(row({ trigger: null }));
  await processCommentReplies(now);
  expect(m.meta).not.toHaveBeenCalled();
  expect(m.update.mock.calls[0][0].data.status).toBe("SKIPPED");
});

it("enrols only commenters who answered after the private reply, reusing the link token", async () => {
  const sentAt = new Date("2026-12-13T09:00:00Z");
  m.find.mockResolvedValue([
    { id: "a", sentAt, conversationId: "acc:u1", linkToken: "tokA", conversation: { lastInboundAt: new Date("2026-12-13T09:30:00Z") } },
    { id: "b", sentAt, conversationId: "acc:u2", linkToken: "tokB", conversation: { lastInboundAt: new Date("2026-12-13T08:00:00Z") } },
  ]);
  await enrolRepliedCommenters(now);
  expect(m.seqCreateMany).toHaveBeenCalledTimes(1);
  expect(m.seqCreateMany).toHaveBeenCalledWith({ data: [{ conversationId: "acc:u1", linkToken: "tokA", step: 1, nextRunAt: now }], skipDuplicates: true });
});
it("keeps the row SENT when the DM went out but storing it locally failed (no second private reply)", async () => {
  m.store.mockRejectedValue(new Error("db down"));
  await processCommentReplies(now);
  expect(m.meta).toHaveBeenCalledTimes(1);
  expect(m.update.mock.calls[0][0].data).toMatchObject({ status: "SENT", conversationId: null, attempts: 1 });
});
