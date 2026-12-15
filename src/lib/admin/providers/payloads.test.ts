import { describe, expect, it } from "vitest";
import {
  buildActivateBody, buildCancelPlanChangeBody, buildCancelSubscriptionBody, buildDeleteBody, buildDuplicateBody,
  buildEmployeeAccessBody, buildSchedulePlanChangeBody, buildSetPasswordBody,
} from "./payloads";

describe("payload builders", () => {
  it("activate", () => expect(buildActivateBody({ providerId: "u", enable: false })).toEqual({ providerId: "u", enable: false }));
  it("cancel subscription is end-of-period and forwards a known stripe mode only", () => {
    expect(buildCancelSubscriptionBody({ providerId: "u", isStripeLive: false })).toEqual({ providerId: "u", immediate: false, isStripeLive: false });
    expect(buildCancelSubscriptionBody({ providerId: "u", isStripeLive: null })).toEqual({ providerId: "u", immediate: false });
  });
  it("schedule / cancel plan change", () => {
    expect(buildSchedulePlanChangeBody({ providerId: "u", planCode: "salon_v3", isStripeLive: true })).toEqual({ providerId: "u", planCode: "salon_v3", isStripeLive: true });
    expect(buildSchedulePlanChangeBody({ providerId: "u", planCode: "salon_v3" })).toEqual({ providerId: "u", planCode: "salon_v3" });
    expect(buildCancelPlanChangeBody({ providerId: "u" })).toEqual({ providerId: "u" });
  });
  it("set password maps providerId to userId", () => {
    expect(buildSetPasswordBody({ providerId: "u", newPassword: "12345678" })).toEqual({ userId: "u", newPassword: "12345678" });
  });
  it("employee access per action", () => {
    expect(buildEmployeeAccessBody({ providerId: "u", action: "create", email: "a@b.fr", password: "12345678" })).toEqual({ providerId: "u", action: "create", email: "a@b.fr", password: "12345678" });
    expect(buildEmployeeAccessBody({ providerId: "u", action: "update", accessId: "x", email: "a@b.fr", password: "" })).toEqual({ providerId: "u", action: "update", accessId: "x", email: "a@b.fr" });
    expect(buildEmployeeAccessBody({ providerId: "u", action: "update", accessId: "x", email: "a@b.fr", password: "12345678" })).toHaveProperty("password", "12345678");
    expect(buildEmployeeAccessBody({ providerId: "u", action: "delete", accessId: "x" })).toEqual({ providerId: "u", action: "delete", accessId: "x" });
  });
  it("duplicate maps providerId to sourceUserId", () => {
    expect(buildDuplicateBody({ providerId: "u", email: "n@b.fr", password: "12345678", name: "A", businessName: "B", phone: "1", countryCode: "+33", address: "x", duplicateAgents: true }))
      .toEqual({ sourceUserId: "u", email: "n@b.fr", password: "12345678", name: "A", businessName: "B", phone: "1", countryCode: "+33", address: "x", duplicateAgents: true });
  });
  it("delete", () => expect(buildDeleteBody({ providerId: "u" })).toEqual({ providerId: "u" }));
});
