import { describe, expect, it } from "vitest";
import { canAccessConversation, conversationScope } from "./scope";

const rep = { id: "rep1", role: "COMMERCIAL" };
describe("inbox scope", () => {
  it("gives managers and admins every conversation", () => {
    expect(conversationScope({ id: "m", role: "MANAGER" })).toEqual({});
    expect(conversationScope({ id: "a", role: "ADMIN" })).toEqual({});
    expect(canAccessConversation({ id: "m", role: "MANAGER" }, { ownerUserId: "rep2" })).toBe(true);
  });
  it("limits a commercial to own account plus assigned salons", () => {
    expect(conversationScope(rep)).toEqual({ channel: "instagram", OR: [{ ownerUserId: "rep1" }, { salon: { is: { assignedToId: "rep1" } } }] });
  });
  it("lets a commercial access only their own or assigned-salon conversations", () => {
    expect(canAccessConversation(rep, { ownerUserId: "rep1" })).toBe(true);
    expect(canAccessConversation(rep, { ownerUserId: null, salon: { assignedToId: "rep1" } })).toBe(true);
    expect(canAccessConversation(rep, { ownerUserId: "rep2" })).toBe(false);
    expect(canAccessConversation(rep, { ownerUserId: null })).toBe(false);
    expect(canAccessConversation(rep, { ownerUserId: null, salon: { assignedToId: "rep2" } })).toBe(false);
  });
  it("never exposes WhatsApp to a commercial, even on their own or assigned salons", () => {
    expect(canAccessConversation(rep, { channel: "whatsapp", ownerUserId: "rep1", salon: { assignedToId: "rep1" } })).toBe(false);
    expect(conversationScope(rep, "whatsapp")).toMatchObject({ channel: "instagram" });
    expect(canAccessConversation({ id: "m", role: "MANAGER" }, { channel: "whatsapp" })).toBe(true);
    expect(conversationScope({ id: "m", role: "MANAGER" }, "whatsapp")).toEqual({ channel: "whatsapp" });
  });
});
