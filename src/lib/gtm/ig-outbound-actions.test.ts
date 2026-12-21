import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), candidate: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/access", () => ({ requireOutboundAccess: vi.fn().mockResolvedValue({ id: "me" }), requireAdmin: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { outboundDm: { create: mocks.create } } }));
vi.mock("./ig-outbound", () => ({ getConfig: vi.fn().mockResolvedValue({ cap: 25 }), countSentToday: vi.fn().mockResolvedValue(0), findValidCandidate: mocks.candidate }));
import { markDmSent } from "./ig-outbound-actions";

const form = (fields: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); return fd; };

beforeEach(() => { mocks.create.mockReset(); mocks.candidate.mockResolvedValue({ handle: "salon", text: "template" }); });
describe("markDmSent", () => {
  it("records the message the operator typed", async () => {
    await markDmSent(form({ prospectId: "p1", text: "  Bonjour !  " }));
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ prospectId: "p1", text: "Bonjour !", status: "SENT" }) });
  });
  it("falls back to the template when the draft is empty", async () => {
    await markDmSent(form({ prospectId: "p1", text: "   " }));
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ text: "template" }) });
  });
  it("rejects an oversized message", async () => {
    await expect(markDmSent(form({ prospectId: "p1", text: "x".repeat(1001) }))).rejects.toThrow();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
