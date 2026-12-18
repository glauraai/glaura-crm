import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ member: vi.fn(), conversation: vi.fn(), config: vi.fn(), request: vi.fn(), store: vi.fn() }));
vi.mock("@/lib/access", () => ({ requireInstagramAdmin: vi.fn(), requireMember: mocks.member, isManagerOrAdmin: (u: { role?: string }) => u.role === "ADMIN" || u.role === "MANAGER" }));
vi.mock("@/lib/db", () => ({ prisma: { instagramConversation: { findUniqueOrThrow: mocks.conversation }, instagramMessage: { updateMany: vi.fn() } } }));
vi.mock("./client", () => ({ inboxConfig: mocks.config, metaRequest: mocks.request }));
vi.mock("./store", () => ({ storeInstagramMessage: mocks.store }));
vi.mock("./qualification-jobs", () => ({}));
vi.mock("./jobs", () => ({}));
vi.mock("@/lib/slugs", () => ({ uniqueSalonSlug: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));
import { replyInstagram } from "./actions";

const form = () => { const fd = new FormData(); fd.set("conversationId", "c1"); fd.set("text", "Salut"); return fd; };
const recent = new Date(Date.now() - 3600_000);
const conv = (extra: object) => ({ id: "c1", participantId: "p", lastInboundAt: recent, ownerUserId: null, providerKey: null, salon: null, ...extra });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.config.mockResolvedValue({ accountId: "acc", token: "t", host: "graph.instagram.com", providerKey: null, ownerUserId: null });
  mocks.request.mockResolvedValue({ message_id: "mid" });
});

describe("replyInstagram access", () => {
  it("lets a commercial reply on their own account using that conversation's providerKey", async () => {
    mocks.member.mockResolvedValue({ id: "rep1", role: "COMMERCIAL" });
    mocks.conversation.mockResolvedValue(conv({ ownerUserId: "rep1", providerKey: "crm_rep1" }));
    mocks.config.mockResolvedValue({ accountId: "acc-rep", token: "t", host: "graph.instagram.com", providerKey: "crm_rep1", ownerUserId: "rep1" });
    await expect(replyInstagram(form())).rejects.toThrow("/instagram");
    expect(mocks.config).toHaveBeenCalledWith("crm_rep1");
    expect(mocks.request).toHaveBeenCalled();
    expect(mocks.store).toHaveBeenCalledWith("acc-rep", expect.anything(), { providerKey: "crm_rep1", ownerUserId: "rep1" });
  });
  it.each([
    ["another rep's conversation", { ownerUserId: "rep2", providerKey: "crm_rep2" }],
    ["the main account's conversation", {}],
  ])("refuses a commercial replying to %s", async (_n, extra) => {
    mocks.member.mockResolvedValue({ id: "rep1", role: "COMMERCIAL" });
    mocks.conversation.mockResolvedValue(conv(extra));
    await expect(replyInstagram(form())).rejects.toThrow("error=");
    expect(mocks.request).not.toHaveBeenCalled(); expect(mocks.store).not.toHaveBeenCalled();
  });
  it("lets a manager reply to any account", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "MANAGER" });
    mocks.conversation.mockResolvedValue(conv({ ownerUserId: "rep2", providerKey: "crm_rep2" }));
    await expect(replyInstagram(form())).rejects.toThrow("/instagram");
    expect(mocks.config).toHaveBeenCalledWith("crm_rep2"); expect(mocks.request).toHaveBeenCalled();
  });
});
