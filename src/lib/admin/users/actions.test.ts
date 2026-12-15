import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  requireAdmin: vi.fn(), logAdminAction: vi.fn(), revalidatePath: vi.fn(), redirect: vi.fn(),
  grantCredits: vi.fn(), refundBooking: vi.fn(), softDeleteCustomer: vi.fn(), getCustomerBooking: vi.fn(),
}));

vi.mock("@/lib/access", () => ({ requireAdmin: () => m.requireAdmin() }));
vi.mock("../audit", () => ({ logAdminAction: (e: unknown) => m.logAdminAction(e) }));
vi.mock("next/cache", async () => ({ revalidatePath: (p: string) => m.revalidatePath(p), updateTag: (await import("@/test/next-cache-mock")).nextCacheMock.module.updateTag }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => m.redirect(to) }));
vi.mock("./gateway-calls", () => ({ grantCredits: m.grantCredits, refundBooking: m.refundBooking }));
vi.mock("./accounts", () => ({ softDeleteCustomer: m.softDeleteCustomer, getCustomerBooking: m.getCustomerBooking }));

import { nextCacheMock } from "@/test/next-cache-mock";
import { deleteCustomerAction, grantCreditsAction, refundBookingAction } from "./actions";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const audit = () => m.logAdminAction.mock.calls.at(-1)![0] as Record<string, unknown>;
const GRANT = { userId: "u1", amountEuros: "10", reason: "Geste commercial", idempotencyKey: "u1_abcdefgh" };
const BOOKING = { user_id: "u1", status: 4, paymentIntentId: "pi_1", captureStatus: "captured", paymentAmountCents: 4500 };

beforeEach(() => {
  nextCacheMock.reset();
  for (const f of Object.values(m)) f.mockReset();
  m.requireAdmin.mockResolvedValue({ id: "admin1", email: "admin@glaura.ai" });
  m.redirect.mockImplementation((to: string) => { throw new Error(`REDIRECT:${to}`); });
});

describe("admin gate", () => {
  it.each([["grant", grantCreditsAction, GRANT], ["refund", refundBookingAction, { userId: "u1", bookingId: "b1", confirm: "on" }], ["delete", deleteCustomerAction, { userId: "u1", confirm: "on" }]] as const)(
    "%s needs requireAdmin and does nothing when it throws", async (_n, fn, body) => {
      m.requireAdmin.mockRejectedValue(new Error("forbidden"));
      await expect(fn(null, fd(body))).rejects.toThrow("forbidden");
      expect(m.grantCredits).not.toHaveBeenCalled(); expect(m.refundBooking).not.toHaveBeenCalled(); expect(m.softDeleteCustomer).not.toHaveBeenCalled();
      expect(m.logAdminAction).not.toHaveBeenCalled();
    });
});

describe("grantCreditsAction", () => {
  it("grants, audits success and reports the balance", async () => {
    m.grantCredits.mockResolvedValue({ ok: true, data: { newBalanceEuros: 25 } });
    const r = await grantCreditsAction(null, fd(GRANT));
    expect(m.grantCredits).toHaveBeenCalledWith({ userId: "u1", amountEuros: 10, reason: "Geste commercial", idempotencyKey: "u1_abcdefgh" });
    expect(r).toMatchObject({ ok: true }); expect(r?.message).toContain("25,00");
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:users", "admin:counts"]);
    expect(audit()).toMatchObject({ action: "customer.grant_credits", targetType: "customer", targetId: "u1", actorId: "admin1", actorEmail: "admin@glaura.ai", ok: true });
  });
  it("rejects above the 100 EUR cap server-side and audits the failure", async () => {
    const r = await grantCreditsAction(null, fd({ ...GRANT, amountEuros: "101" }));
    expect(r?.ok).toBe(false); expect(m.grantCredits).not.toHaveBeenCalled();
    expect(audit()).toMatchObject({ ok: false, targetId: "u1" });
  });
  it("rejects a missing reason", async () => {
    expect((await grantCreditsAction(null, fd({ ...GRANT, reason: "ab" })))?.ok).toBe(false);
    expect(m.grantCredits).not.toHaveBeenCalled();
  });
  it("surfaces the replay of an idempotency key and gateway errors", async () => {
    m.grantCredits.mockResolvedValueOnce({ ok: true, data: { alreadyGranted: true } });
    expect((await grantCreditsAction(null, fd(GRANT)))?.message).toContain("déjà");
    m.grantCredits.mockResolvedValueOnce({ ok: false, error: "boom" });
    expect(await grantCreditsAction(null, fd(GRANT))).toEqual({ ok: false, message: "boom" });
    expect(audit()).toMatchObject({ ok: false, error: "boom" });
  });
});

describe("refundBookingAction", () => {
  const body = { userId: "u1", bookingId: "b1", confirm: "on" };
  it("requires the confirm checkbox", async () => {
    expect((await refundBookingAction(null, fd({ userId: "u1", bookingId: "b1" })))?.ok).toBe(false);
    expect(m.refundBooking).not.toHaveBeenCalled();
  });
  it("refunds a refundable booking of the customer", async () => {
    m.getCustomerBooking.mockResolvedValue(BOOKING);
    m.refundBooking.mockResolvedValue({ ok: true, data: { amountRefundedCents: 4500, emailSent: true } });
    const r = await refundBookingAction(null, fd(body));
    expect(m.refundBooking).toHaveBeenCalledWith({ bookingId: "b1" });
    expect(r?.message).toContain("45,00");
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:users", "admin:counts", "admin:bookings"]);
    expect(audit()).toMatchObject({ action: "customer.refund_booking", ok: true, payload: { bookingId: "b1" } });
  });
  it("tells the operator when no email was sent", async () => {
    m.getCustomerBooking.mockResolvedValue(BOOKING);
    m.refundBooking.mockResolvedValue({ ok: true, data: { amountRefundedCents: 4500, emailSent: false } });
    expect((await refundBookingAction(null, fd(body)))?.message).toContain("manuellement");
  });
  it("refuses a booking that belongs to someone else", async () => {
    m.getCustomerBooking.mockResolvedValue({ ...BOOKING, user_id: "other" });
    expect((await refundBookingAction(null, fd(body)))?.ok).toBe(false);
    expect(m.refundBooking).not.toHaveBeenCalled(); expect(audit()).toMatchObject({ ok: false });
  });
  it("refuses a non-refundable booking without calling the gateway", async () => {
    m.getCustomerBooking.mockResolvedValue({ ...BOOKING, status: 6 });
    expect((await refundBookingAction(null, fd(body)))?.ok).toBe(false);
    expect(m.refundBooking).not.toHaveBeenCalled();
  });
});

describe("deleteCustomerAction", () => {
  it("soft-deletes then redirects to the list", async () => {
    m.softDeleteCustomer.mockResolvedValue({ ok: true });
    await expect(deleteCustomerAction(null, fd({ userId: "u1", confirm: "on" }))).rejects.toThrow("REDIRECT:/admin/utilisateurs");
    expect(m.softDeleteCustomer).toHaveBeenCalledWith("u1");
    expect(audit()).toMatchObject({ action: "customer.delete", ok: true });
  });
  it("reports failures and audits them", async () => {
    m.softDeleteCustomer.mockResolvedValue({ ok: false, error: "Client introuvable." });
    expect(await deleteCustomerAction(null, fd({ userId: "u1", confirm: "on" }))).toEqual({ ok: false, message: "Client introuvable." });
    expect(audit()).toMatchObject({ ok: false, error: "Client introuvable." });
  });
  it("needs the confirm checkbox", async () => {
    expect((await deleteCustomerAction(null, fd({ userId: "u1" })))?.ok).toBe(false);
    expect(m.softDeleteCustomer).not.toHaveBeenCalled();
  });
});
