import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ member: vi.fn(), conversation: vi.fn(), config: vi.fn(), request: vi.fn(), store: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/access", () => ({ requireInstagramAdmin: vi.fn(), requireInboxMember: mocks.member, isManagerOrAdmin: (u: { role?: string }) => u.role === "ADMIN" || u.role === "MANAGER" }));
vi.mock("@/lib/db", () => ({ prisma: { instagramConversation: { findUniqueOrThrow: mocks.conversation }, instagramMessage: { updateMany: vi.fn() } } }));
vi.mock("./client", () => ({ inboxConfig: mocks.config, metaRequest: mocks.request }));
vi.mock("./whatsapp", () => ({ sendWhatsappText: mocks.send, WHATSAPP_KEY: "crm_whatsapp", WHATSAPP_CONVERSATION_PREFIX: "crm_whatsapp:" }));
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
  it("lets a manager reply on the main Glaura account", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "MANAGER" });
    mocks.conversation.mockResolvedValue(conv({ ownerUserId: null, providerKey: null }));
    await expect(replyInstagram(form())).rejects.toThrow("/instagram");
    expect(mocks.request).toHaveBeenCalled();
  });
  it("keeps a manager out of a rep's own inbox", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "MANAGER" });
    mocks.conversation.mockResolvedValue(conv({ ownerUserId: "rep2", providerKey: "crm_rep2" }));
    await expect(replyInstagram(form())).rejects.toThrow("error=");
    expect(mocks.request).not.toHaveBeenCalled();
  });
});

describe("replyInstagram whatsapp", () => {
  const wa = (extra: object = {}) => conv({ id: "crm_whatsapp:33612345678", participantId: "33612345678", channel: "whatsapp", providerKey: "crm_whatsapp", ...extra });
  const waForm = () => { const fd = form(); fd.set("conversationId", "crm_whatsapp:33612345678"); return fd; };
  it("sends through the gateway with the waId and stores the outbound message", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "MANAGER" });
    mocks.conversation.mockResolvedValue(wa());
    mocks.send.mockResolvedValue({ messageId: "wamid.9" });
    await expect(replyInstagram(waForm())).rejects.toThrow("/whatsapp?conversation=");
    expect(mocks.send).toHaveBeenCalledWith("33612345678", "Salut");
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.store).toHaveBeenCalledWith("crm_whatsapp", expect.objectContaining({ id: "wamid.9", participantId: "33612345678", incoming: false, text: "Salut", channel: "whatsapp" }), { providerKey: "crm_whatsapp", ownerUserId: null });
  });
  it("surfaces the gateway window error and stores nothing", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "ADMIN" });
    mocks.conversation.mockResolvedValue(wa());
    mocks.send.mockRejectedValue(new Error("La fenêtre de réponse de 24 heures est fermée."));
    await expect(replyInstagram(waForm())).rejects.toThrow(encodeURIComponent("La fenêtre de réponse de 24 heures est fermée."));
    expect(mocks.store).not.toHaveBeenCalled();
  });
  it("refuses a commercial, even one assigned to the linked salon", async () => {
    mocks.member.mockResolvedValue({ id: "rep1", role: "COMMERCIAL" });
    mocks.conversation.mockResolvedValue(wa({ ownerUserId: "rep1", salon: { assignedToId: "rep1" } }));
    await expect(replyInstagram(waForm())).rejects.toThrow("error=");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps the 24h window check", async () => {
    mocks.member.mockResolvedValue({ id: "m", role: "MANAGER" });
    mocks.conversation.mockResolvedValue(wa({ lastInboundAt: new Date(Date.now() - 48 * 3600_000) }));
    await expect(replyInstagram(waForm())).rejects.toThrow("error=");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
