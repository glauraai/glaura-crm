import { describe, expect, it } from "vitest";
import { deleteUserSchema, grantCreditsSchema, listParamsSchema, parseEuros, refundBookingSchema } from "./schemas";

const grant = (o: Record<string, string>) => grantCreditsSchema.safeParse({ userId: "u1", amountEuros: "10", reason: "Geste commercial", idempotencyKey: "u1_abcdefgh", ...o });

describe("parseEuros", () => {
  it.each([["10", 10], ["12,5", 12.5], [" 7.25 ", 7.25]])("parses %s", (raw, n) => expect(parseEuros(raw)).toBe(n));
  it.each(["", "abc", "-5", "1.234", "1e3"])("rejects %s", (raw) => expect(parseEuros(raw)).toBeNaN());
});

describe("grantCreditsSchema", () => {
  it("accepts a valid grant and converts the amount", () => expect(grant({ amountEuros: "10,50" })).toMatchObject({ success: true, data: { amountEuros: 10.5 } }));
  it("accepts exactly the 100 EUR cap", () => expect(grant({ amountEuros: "100" }).success).toBe(true));
  it("rejects above the cap", () => expect(grant({ amountEuros: "100.01" }).success).toBe(false));
  it("rejects zero and garbage", () => { expect(grant({ amountEuros: "0" }).success).toBe(false); expect(grant({ amountEuros: "x" }).success).toBe(false); });
  it("requires a reason of 3+ characters", () => { expect(grant({ reason: "ab" }).success).toBe(false); expect(grant({ reason: "  ab  " }).success).toBe(false); });
  it("requires an idempotency key of 8+ characters", () => expect(grant({ idempotencyKey: "short" }).success).toBe(false));
  it("rejects path-like user ids", () => expect(grant({ userId: "a/b" }).success).toBe(false));
});

describe("confirmation", () => {
  it("refund requires the checkbox", () => {
    expect(refundBookingSchema.safeParse({ userId: "u1", bookingId: "b1" }).success).toBe(false);
    expect(refundBookingSchema.safeParse({ userId: "u1", bookingId: "b1", confirm: "on" }).success).toBe(true);
  });
  it("delete requires the checkbox", () => {
    expect(deleteUserSchema.safeParse({ userId: "u1" }).success).toBe(false);
    expect(deleteUserSchema.safeParse({ userId: "u1", confirm: "on" }).success).toBe(true);
  });
});

describe("listParamsSchema", () => {
  it("falls back to empty values on bad input", () => expect(listParamsSchema.parse({ q: "x".repeat(500), cursor: "y".repeat(500) })).toEqual({ q: "", cursor: "" }));
});
