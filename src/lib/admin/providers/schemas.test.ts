import { describe, expect, it } from "vitest";
import {
  activateSchema, cancelSubscriptionSchema, deleteProviderSchema, duplicateSchema, editProfileSchema, employeeAccessSchema,
  offerLinkSchema, providerIdSchema, schedulePlanSchema, SCHEDULABLE_PLANS, setPasswordSchema, changeEmailSchema,
} from "./schemas";

describe("providerIdSchema", () => {
  it("rejects path-like and empty ids", () => {
    for (const bad of ["", "  ", "a/b", "a\\b", ".", ".."]) expect(providerIdSchema.safeParse(bad).success).toBe(false);
    expect(providerIdSchema.parse(" abc123 ")).toBe("abc123");
  });
});

describe("editProfileSchema", () => {
  const ok = { providerId: "u", name: "Léa", companyName: "Chez Léa" };
  it("applies defaults", () => {
    expect(editProfileSchema.parse(ok)).toMatchObject({ phone: "", countryCode: "+33", address: "" });
  });
  it("rejects bad phone, country code and empty names", () => {
    expect(editProfileSchema.safeParse({ ...ok, phone: "abc" }).success).toBe(false);
    expect(editProfileSchema.safeParse({ ...ok, countryCode: "33" }).success).toBe(false);
    expect(editProfileSchema.safeParse({ ...ok, name: " " }).success).toBe(false);
  });
});

describe("email / password", () => {
  it("normalizes and validates email", () => {
    expect(changeEmailSchema.parse({ providerId: "u", email: "  Foo@Bar.FR " }).email).toBe("foo@bar.fr");
    expect(changeEmailSchema.safeParse({ providerId: "u", email: "nope" }).success).toBe(false);
  });
  it("enforces the backend password floor and a confirmation", () => {
    expect(setPasswordSchema.safeParse({ providerId: "u", newPassword: "1234567", confirm: "on" }).success).toBe(false);
    expect(setPasswordSchema.safeParse({ providerId: "u", newPassword: "12345678" }).success).toBe(false);
    expect(setPasswordSchema.safeParse({ providerId: "u", newPassword: "12345678", confirm: "on" }).success).toBe(true);
  });
});

describe("employeeAccessSchema", () => {
  it("validates each action", () => {
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "create", email: "a@b.fr", password: "12345678" }).success).toBe(true);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "create", email: "a@b.fr", password: "short" }).success).toBe(false);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "update", accessId: "x", email: "a@b.fr", password: "" }).success).toBe(true);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "update", accessId: "x", email: "a@b.fr", password: "short" }).success).toBe(false);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "delete", accessId: "x" }).success).toBe(false);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "delete", accessId: "x", confirm: "on" }).success).toBe(true);
    expect(employeeAccessSchema.safeParse({ providerId: "u", action: "nuke" }).success).toBe(false);
  });
});

describe("activateSchema", () => {
  it("activating needs no confirmation, deactivating does", () => {
    expect(activateSchema.parse({ providerId: "u", enable: "true" }).enable).toBe(true);
    expect(activateSchema.safeParse({ providerId: "u", enable: "false" }).success).toBe(false);
    expect(activateSchema.parse({ providerId: "u", enable: "false", confirm: "on" }).enable).toBe(false);
  });
});

describe("destructive schemas", () => {
  it("cancel subscription and delete require confirmation", () => {
    expect(cancelSubscriptionSchema.safeParse({ providerId: "u" }).success).toBe(false);
    expect(cancelSubscriptionSchema.safeParse({ providerId: "u", confirm: "on" }).success).toBe(true);
    expect(deleteProviderSchema.safeParse({ providerId: "u", confirmName: "" }).success).toBe(false);
    expect(deleteProviderSchema.safeParse({ providerId: "u", confirmName: "Chez Léa" }).success).toBe(true);
  });
});

describe("duplicateSchema", () => {
  it("parses the agents checkbox", () => {
    const base = { providerId: "u", email: "n@b.fr", password: "12345678", name: "A", businessName: "B" };
    expect(duplicateSchema.parse(base).duplicateAgents).toBe(false);
    expect(duplicateSchema.parse({ ...base, duplicateAgents: "on" }).duplicateAgents).toBe(true);
  });
});

describe("plan codes", () => {
  it("offers only current V3 codes with cadence suffixes", () => {
    expect(SCHEDULABLE_PLANS.map((p) => p.code)).toEqual([
      "essentiel_v3", "essentiel_v3_annual_3x", "essentiel_v3_annual_1x",
      "solo_pro_v3", "solo_pro_v3_annual_3x", "solo_pro_v3_annual_1x",
      "salon_v3", "salon_v3_annual_3x", "salon_v3_annual_1x",
    ]);
    expect(schedulePlanSchema.safeParse({ providerId: "u", planCode: "basic" }).success).toBe(false);
    expect(schedulePlanSchema.safeParse({ providerId: "u", planCode: "salon_v3_annual_1x" }).success).toBe(true);
  });
  it("validates offer link inputs", () => {
    expect(offerLinkSchema.parse({ providerId: "u", planCode: "salon_v3", cadence: "MONTHLY" })).toMatchObject({ lauraChannels: "none", discountPercent: 0 });
    expect(offerLinkSchema.safeParse({ providerId: "u", planCode: "salon_v3", cadence: "WEEKLY" }).success).toBe(false);
    expect(offerLinkSchema.safeParse({ providerId: "u", planCode: "salon_v3", cadence: "MONTHLY", lauraChannels: "marketing_only" }).success).toBe(false);
    expect(offerLinkSchema.safeParse({ providerId: "u", planCode: "salon_v3", cadence: "MONTHLY", discountPercent: "95" }).success).toBe(false);
  });
});
