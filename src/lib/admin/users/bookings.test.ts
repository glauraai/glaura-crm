import { describe, expect, it } from "vitest";
import { bookingBelongsTo, capturedAmountCents, checkRefund, mergeBookings, statusLabel, toBookingRow } from "./bookings";

const paid = { status: 4, paymentIntentId: "pi_1", captureStatus: "captured", paymentAmountCents: 4500 };

describe("mergeBookings", () => {
  it("dedupes by id across both query results and sorts newest first", () => {
    const a = [{ id: "b1", data: { booking_time: new Date(1000) } }, { id: "b2", data: { booking_time: new Date(3000) } }];
    const b = [{ id: "b2", data: { booking_time: new Date(3000) } }, { id: "b3", data: { booking_time: new Date(2000) } }];
    expect(mergeBookings(a, b).map((x) => x.id)).toEqual(["b2", "b3", "b1"]);
  });
  it("puts bookings without a date last", () => expect(mergeBookings([{ id: "x", data: {} }, { id: "y", data: { booking_time: new Date(1) } }]).map((x) => x.id)).toEqual(["y", "x"]));
});

describe("bookingBelongsTo", () => {
  it("matches user_id, userId and userInfo.id", () => {
    expect(bookingBelongsTo({ user_id: "u" }, "u")).toBe(true);
    expect(bookingBelongsTo({ userId: "u" }, "u")).toBe(true);
    expect(bookingBelongsTo({ userInfo: { id: "u" } }, "u")).toBe(true);
    expect(bookingBelongsTo({ user_id: "other", userInfo: { id: "other" } }, "u")).toBe(false);
  });
});

describe("checkRefund (adminRefundBooking rules)", () => {
  it("offers a captured paid booking with its amount", () => expect(checkRefund(paid)).toEqual({ refundable: true, amountCents: 4500 }));
  it.each([2, 3, 6, 12])("blocks status %i", (status) => expect(checkRefund({ ...paid, status }).refundable).toBe(false));
  it("allows status 13 (backend does not block it)", () => expect(checkRefund({ ...paid, status: 13 }).refundable).toBe(true));
  it("requires a payment intent (or a pi_ transaction uid) and a captured payment", () => {
    expect(checkRefund({ ...paid, paymentIntentId: "" }).refundable).toBe(false);
    expect(checkRefund({ ...paid, paymentIntentId: undefined, transaction_uid: ["x", "pi_9"] }).refundable).toBe(true);
    expect(checkRefund({ ...paid, captureStatus: "authorized" }).refundable).toBe(false);
  });
  it("blocks already refunded and zero amounts", () => {
    expect(checkRefund({ ...paid, paymentStatus: "refunded" }).refundable).toBe(false);
    expect(checkRefund({ ...paid, paymentAmountCents: 0 }).refundable).toBe(false);
  });
  it("leaves the amount to the server for balance payments", () => expect(checkRefund({ ...paid, balancePayments: [{}] })).toEqual({ refundable: true, amountCents: null }));
});

describe("capturedAmountCents", () => {
  it("subtracts product card refunds from paymentAmountCents", () => expect(capturedAmountCents({ paymentAmountCents: 5000, products: [{ stripeRefundedCents: 500 }] })).toBe(4500));
  it("derives a full payment from amount + products - gift card", () => expect(capturedAmountCents({ paymentType: "full", amount: 30, productsTotalCents: 500, giftCardRedemptionAmountCents: 1000 })).toBe(2500));
  it("derives a deposit from depositAmount", () => expect(capturedAmountCents({ paymentType: "deposit", amount: 80, depositAmount: 10 })).toBe(1000));
});

describe("toBookingRow", () => {
  it("extracts salon, service, amount and labels", () => {
    const row = toBookingRow({ id: "b1", data: { ...paid, service_provider_id: "p1", serviceProviderInfo: { name: "Chez Léa" }, services: [{ serviceName: "Coupe" }], amount: 45, booking_time: new Date(1000), paymentStatus: "paid" } });
    expect(row).toMatchObject({ id: "b1", providerId: "p1", providerName: "Chez Léa", serviceName: "Coupe", amountEuros: 45, statusLabel: "Confirmée", paymentStatus: "paid" });
  });
  it("falls back to serviceInfo and serviceProviderInfo.id", () => {
    expect(toBookingRow({ id: "b", data: { serviceInfo: { service_name: "Soin" }, serviceProviderInfo: { id: "p9" } } })).toMatchObject({ serviceName: "Soin", providerId: "p9" });
  });
  it("labels refunded bookings", () => expect(statusLabel({ status: 4, refundIds: ["re_1"] })).toBe("Remboursée"));
});
