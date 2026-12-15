import { describe, expect, it } from "vitest";
import { pickBillingFields, toPlain } from "./serialize";

describe("serialize", () => {
  it("converts timestamps recursively", () => {
    const ts = { toMillis: () => 0 };
    expect(toPlain({ a: ts, b: [ts], c: 1 })).toEqual({ a: "1970-01-01T00:00:00.000Z", b: ["1970-01-01T00:00:00.000Z"], c: 1 });
  });
  it("keeps only billing fields", () => {
    const out = pickBillingFields({ stripeSubscriptionId: "sub", stripeSubscriptionStatus: "active", pendingPlanChange: { planCode: "x" }, billingExempt: true, initialPassword: "secret", fcm: "tok", email: "a@b.fr" });
    expect(Object.keys(out).sort()).toEqual(["billingExempt", "pendingPlanChange", "stripeSubscriptionId", "stripeSubscriptionStatus"]);
  });
});
