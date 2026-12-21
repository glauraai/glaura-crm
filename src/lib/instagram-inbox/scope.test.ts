import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canAccessConversation, conversationScope } from "./scope";

const rep = { id: "rep1", role: "COMMERCIAL" };
const admin = { id: "a", role: "ADMIN" };
const manager = { id: "m", role: "MANAGER" };
const insta = { id: "i", role: "INSTAGRAM" };
const MAIN = "crm_glaurapro";

beforeEach(() => { vi.stubEnv("CRM_INSTAGRAM_PROVIDER_ID", MAIN); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("inbox scope", () => {
  it("shows the desk only the @glaura.pro inbox (legacy + main provider) and their own account", () => {
    for (const u of [admin, manager, insta]) {
      expect(conversationScope(u, "instagram")).toEqual({ channel: "instagram", OR: [{ ownerUserId: null }, { providerKey: MAIN }, { ownerUserId: u.id }] });
    }
  });
  it("keeps reps' own inboxes away from the desk", () => {
    for (const u of [admin, manager, insta]) {
      expect(canAccessConversation(u, { ownerUserId: "rep1", providerKey: "crm_rep1" })).toBe(false);
      expect(canAccessConversation(u, { ownerUserId: null })).toBe(true);
      expect(canAccessConversation(u, { ownerUserId: "owner-of-main", providerKey: MAIN })).toBe(true);
    }
    expect(canAccessConversation(manager, { ownerUserId: "m", providerKey: "crm_m" })).toBe(true);
  });
  it("without a configured main provider, the desk keeps legacy threads and its own account", () => {
    vi.stubEnv("CRM_INSTAGRAM_PROVIDER_ID", "");
    expect(conversationScope(admin, "instagram")).toEqual({ channel: "instagram", OR: [{ ownerUserId: null }, { ownerUserId: "a" }] });
    expect(canAccessConversation(admin, { ownerUserId: "x", providerKey: "" })).toBe(false);
  });
  it("limits a commercial to own account plus assigned salons", () => {
    expect(conversationScope(rep)).toEqual({ channel: "instagram", OR: [{ ownerUserId: "rep1" }, { salon: { is: { assignedToId: "rep1" } } }] });
    expect(canAccessConversation(rep, { ownerUserId: "rep1" })).toBe(true);
    expect(canAccessConversation(rep, { ownerUserId: null, salon: { assignedToId: "rep1" } })).toBe(true);
    expect(canAccessConversation(rep, { ownerUserId: "rep2" })).toBe(false);
    expect(canAccessConversation(rep, { ownerUserId: null })).toBe(false);
    expect(canAccessConversation(rep, { ownerUserId: "a", providerKey: MAIN })).toBe(false);
  });
  it("WhatsApp: desk only", () => {
    expect(canAccessConversation(rep, { channel: "whatsapp", ownerUserId: "rep1", salon: { assignedToId: "rep1" } })).toBe(false);
    expect(conversationScope(rep, "whatsapp")).toMatchObject({ channel: "instagram" });
    expect(canAccessConversation(manager, { channel: "whatsapp" })).toBe(true);
    expect(conversationScope(manager, "whatsapp")).toEqual({ channel: "whatsapp" });
  });
});
