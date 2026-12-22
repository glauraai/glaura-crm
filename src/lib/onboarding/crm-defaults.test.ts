import { describe, expect, it } from "vitest";
import { CRM_REVIEW_TARGET, withCrmDefaults } from "./crm-defaults";

describe("withCrmDefaults", () => {
  it("imports published reviews for a CRM button job with no overrides", () => {
    expect(withCrmDefaults(true, undefined)).toEqual({ reviewTarget: CRM_REVIEW_TARGET });
  });

  it("keeps the contact-login overrides of a CRM job", () => {
    expect(withCrmDefaults(true, { loginEmail: "a@b.fr", sendWelcomeEmail: false })).toEqual({
      loginEmail: "a@b.fr",
      sendWelcomeEmail: false,
      reviewTarget: CRM_REVIEW_TARGET,
    });
  });

  it("never touches jobs that carry their own config", () => {
    const config = { mode: "enrich" as const, reviewTarget: 0 };
    expect(withCrmDefaults(false, config)).toBe(config);
    expect(withCrmDefaults(false, undefined)).toBeUndefined();
  });
});
