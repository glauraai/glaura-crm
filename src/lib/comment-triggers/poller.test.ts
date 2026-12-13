import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ inbox: vi.fn(), meta: vi.fn(), ingest: vi.fn() }));
vi.mock("@/lib/instagram-inbox/client", () => ({ inboxConfig: m.inbox, metaRequest: m.meta }));
vi.mock("./ingest", () => ({ ingestComment: m.ingest }));
import { pollRecentComments } from "./poller";

const now = new Date("2026-12-13T10:00:00Z");
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "true"); vi.spyOn(console, "error").mockImplementation(() => {}); m.inbox.mockResolvedValue({ accountId: "acc", ownerIds: ["acc"] }); });

it("ingests recent comments of recent posts only", async () => {
  m.meta.mockImplementation(async (path: string) => path.includes("/media?") ? { data: [{ id: "p1", timestamp: "2026-12-12T00:00:00Z" }, { id: "old", timestamp: "2026-11-01T00:00:00Z" }] }
    : { data: [{ id: "c1", text: "DEMO", timestamp: "2026-12-13T09:00:00Z", from: { id: "u1", username: "lea" } }, { id: "c0", text: "vieux", timestamp: "2026-11-30T00:00:00Z" }] });
  expect(await pollRecentComments(now)).toBe(1);
  expect(m.ingest).toHaveBeenCalledTimes(1);
  expect(m.ingest).toHaveBeenCalledWith(expect.objectContaining({ commentId: "c1", mediaId: "p1", fromId: "u1" }), ["acc"], now);
});
it("survives Meta errors", async () => {
  m.meta.mockRejectedValue(new Error("boom"));
  await expect(pollRecentComments(now)).resolves.toBe(0);
});
it("does nothing when disabled", async () => {
  vi.stubEnv("COMMENT_TRIGGERS_ENABLED", "false");
  await pollRecentComments(now);
  expect(m.meta).not.toHaveBeenCalled();
});
