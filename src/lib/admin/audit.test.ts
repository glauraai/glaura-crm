import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let fail = false;
const create = vi.fn(async (..._args: unknown[]) => { if (fail) throw new Error("db down"); return {}; });
vi.mock("@/lib/db", () => ({ prisma: { adminAuditLog: { create: (a: unknown) => create(a) } } }));

import { logAdminAction } from "./audit";

describe("logAdminAction", () => {
  beforeEach(() => { fail = false; create.mockClear(); });

  it("writes the entry", async () => {
    await logAdminAction({ actorId: "u1", action: "provider.disable", targetType: "provider", targetId: "p1", payload: { a: 1 }, ok: true });
    expect(create).toHaveBeenCalledWith({
      data: { actorId: "u1", actorEmail: null, action: "provider.disable", targetType: "provider", targetId: "p1", payload: { a: 1 }, ok: true, error: null },
    });
  });

  it("defaults optional fields", async () => {
    await logAdminAction({ actorId: "u1", action: "a", targetType: "t", ok: false, error: "boom" });
    expect((create.mock.calls[0][0] as { data: object }).data).toMatchObject({ targetId: null, payload: undefined, error: "boom" });
  });

  it("never throws and logs on failure", async () => {
    fail = true;
    const original = console.error;
    const spy = vi.fn();
    console.error = spy;
    const r = await logAdminAction({ actorId: "u1", action: "a", targetType: "t", ok: true });
    expect(r).toBeUndefined();
    expect(spy.mock.calls.length).toBe(1);
    console.error = original;
  });
});
