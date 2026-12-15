import { describe, expect, it } from "vitest";
import { aggregateBookings, parseAmount, platformCollected } from "./bookings-aggregate";
import type { RawBooking } from "./booking-rules";

const bk = (o: Record<string, unknown>): RawBooking => ({ id: String(Math.random()), service_provider_id: "p1", serviceProviderInfo: { name: "Salon A", email: "a@a.fr" }, status: 4, amount: 30, bookingOrigin: "app", createdAt: 1000, ...o });

describe("aggregateBookings", () => {
  const docs = [
    bk({ id: "1", amount: 50 }),
    bk({ id: "2", status: 5, amount: "20", bookingOrigin: "website" }),
    bk({ id: "3", status: 2, amount: 99, bookingOrigin: "panelManual" }),
    bk({ id: "4", status: 0 }), // excluded
    bk({ id: "5", service_provider_id: "TgQhaW2D3JPPgO8sYD5oioScLUG2" }), // test provider
    bk({ id: "6", service_provider_id: "p2", serviceProviderInfo: { name: "Salon B" }, status: 4, amount: 10, bookingOrigin: undefined }),
    bk({ id: "7", service_provider_id: "" }),
    bk({ id: "8", service_provider_id: "p2", status: 12, bookingOrigin: "instagram_dm", instagramDm: { threadId: "t", date: "d", time: "h" } }),
  ];
  const r = aggregateBookings(docs);
  it("counts and groups", () => {
    expect(r.totalBookings).toBe(4);
    expect(r.providerCount).toBe(2);
    expect(r.avgPerProvider).toBe(2);
    expect(r.categories).toEqual({ validated: 3, pending: 0, cancelled: 1 });
  });
  it("revenue counts validated bookings only", () => {
    expect(r.revenue).toBe(80);
  });
  it("buckets raw origins (null origin -> other)", () => {
    expect(r.origins).toEqual({ app: 1, appManual: 0, website: 1, panelManual: 1, other: 1 });
    expect(r.sources.app).toBe(2); // classifier counts the legacy null origin as app
  });
  it("keeps Laura pending holds that the report exclusion drops", () => {
    expect(r.laura).toEqual({ total: 1, pending: 1, validated: 0, cancelled: 0 });
  });
  it("ranks providers by validated bookings and lists only validated rows", () => {
    expect(r.providers.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(r.providers[0].validated).toHaveLength(2);
    expect(r.providers[0].counts).toMatchObject({ total: 3, validated: 2, cancelled: 1 });
    expect(r.providers[1].name).toBe("Salon B");
  });
});

describe("platformCollected / parseAmount", () => {
  const paid = { paymentIntentId: "pi", paymentConfirmedAt: 1 };
  it("needs intent and confirmation on a validated booking", () => {
    expect(platformCollected(bk({ ...paid, paymentAmountCents: 1500 }))).toBe(15);
    expect(platformCollected(bk({ paymentIntentId: "pi", paymentAmountCents: 1500 }))).toBe(0);
    expect(platformCollected(bk({ ...paid, status: 2, paymentAmountCents: 1500 }))).toBe(0);
  });
  it("falls back to deposit or full price", () => {
    expect(platformCollected(bk({ ...paid, paymentType: " Deposit ", depositAmount: "5" }))).toBe(5);
    expect(platformCollected(bk({ ...paid, paymentType: "full", services: [{ servicePrice: 20 }, { price: 15 }] }))).toBe(35);
    expect(platformCollected(bk({ ...paid, paymentType: "full", servicePrice: 40 }))).toBe(40);
    expect(platformCollected(bk({ ...paid }))).toBe(0);
  });
  it("parses amounts defensively", () => {
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount(undefined)).toBe(0);
    expect(parseAmount(NaN)).toBe(0);
  });
});
