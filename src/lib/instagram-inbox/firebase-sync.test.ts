import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ findMany: vi.fn(), update: vi.fn() }));
vi.mock("./client", () => ({ inboxConfig: vi.fn() }));
vi.mock("./store", () => ({ storeInstagramMessage: vi.fn() }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { instagramAccount: { findMany: db.findMany, update: db.update } } }));
import { getDb } from "@/lib/firebase-admin";
import { inboxConfig } from "./client";
import { storeInstagramMessage } from "./store";
import { firebaseMessage, syncFirebaseInbox } from "./firebase-sync";
it("excludes WhatsApp and Glaura chats from the shared Firebase collection", () => {
  for (const channel of ["whatsapp", "glaura"]) expect(firebaseMessage("mid", "person", { channel }, { text: "private", direction: "inbound", timestamp: new Date() })).toBeNull();
});
it("accepts legacy Instagram threads and preserves the inbound direction", () => {
  const date = new Date();
  expect(firebaseMessage("mid", "person", { participantUsername: "salon" }, { text: "Bonjour", direction: "inbound", timestamp: { toDate: () => date } })).toEqual({ id: "mid", participantId: "person", username: "salon", incoming: true, text: "Bonjour", sentAt: date });
});
it("does not expose deleted message content", () => {
  expect(firebaseMessage("mid", "person", {}, { text: "deleted content", deletedOnInstagram: true, direction: "outbound", timestamp: new Date() })?.text).toBe("[Message supprimé]");
});

describe("multi-account sync", () => {
  const ts = (d: Date) => ({ toDate: () => d });
  const date = new Date("2026-12-18T10:00:00Z");
  const threadDoc = (id: string) => ({ id, data: () => ({}), ref: { collection: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [{ id: `m-${id}`, data: () => ({ direction: "inbound", text: "hi", timestamp: ts(date) }) }] }) }) }) }) } });
  const read: string[] = [];
  beforeEach(() => {
    read.length = 0; vi.resetAllMocks(); vi.stubEnv("CRM_INSTAGRAM_PROVIDER_ID", "main-provider");
    const query = (id: string) => { const q: Record<string, unknown> = {}; for (const k of ["where", "orderBy", "limit", "startAfter"]) q[k] = () => q; q.get = async () => ({ docs: [threadDoc(`t-${id}`)], size: 1 }); return q; };
    vi.mocked(getDb).mockReturnValue({ collection: () => ({ doc: (id: string) => { read.push(id); return { collection: () => query(id) }; } }) } as never);
    vi.mocked(inboxConfig).mockImplementation(async (key?: string | null) => key ? ({ accountId: `acc-${key}`, providerId: key, providerKey: key, ownerUserId: key.replace("crm_", "") }) as never : ({ accountId: "acc-main", providerId: "main-provider", providerKey: null, ownerUserId: null }) as never);
    db.findMany.mockResolvedValue([{ id: "a1", providerKey: "crm_u1" }, { id: "a2", providerKey: "main-provider" }]);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("syncs main plus every active rep account and assigns the owner per account", async () => {
    const result = await syncFirebaseInbox();
    expect(read).toEqual(["main-provider", "crm_u1"]);
    expect(storeInstagramMessage).toHaveBeenCalledWith("acc-main", expect.objectContaining({ id: "m-t-main-provider" }), { providerKey: null, ownerUserId: null });
    expect(storeInstagramMessage).toHaveBeenCalledWith("acc-crm_u1", expect.objectContaining({ id: "m-t-crm_u1" }), { providerKey: "crm_u1", ownerUserId: "u1" });
    expect(result.synced).toEqual(["main", "crm_u1"]);
    expect(db.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { lastSyncAt: expect.any(Date), lastError: null } });
  });
  it("records a failing rep account without blocking the others", async () => {
    vi.mocked(inboxConfig).mockImplementation(async (key?: string | null) => key ? Promise.reject(new Error("vault down")) : ({ accountId: "acc-main", providerId: "main-provider", providerKey: null, ownerUserId: null }) as never);
    const result = await syncFirebaseInbox();
    expect(result.synced).toEqual(["main"]);
    expect(db.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { lastError: expect.stringContaining("Synchronisation") } });
  });
});
