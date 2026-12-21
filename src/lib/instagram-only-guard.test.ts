import { describe, expect, it } from "vitest";
import { instagramOnlyGuard } from "./instagram-only-guard";

describe("instagramOnlyGuard", () => {
  it("leaves every other role alone", () => {
    for (const role of ["ADMIN", "MANAGER", "COMMERCIAL", null, undefined]) {
      expect(instagramOnlyGuard(role, "GET", "/salons")).toEqual({ kind: "allow" });
    }
  });
  it("lets the Instagram login into its section, sign-in and sign-out", () => {
    for (const path of ["/instagram", "/instagram/compte", "/instagram/callback", "/whatsapp", "/automatisations", "/outbound", "/login", "/api/auth/signout"]) {
      expect(instagramOnlyGuard("INSTAGRAM", "GET", path)).toEqual({ kind: "allow" });
    }
    expect(instagramOnlyGuard("INSTAGRAM", "POST", "/instagram")).toEqual({ kind: "allow" });
  });
  it("redirects other pages back to the inbox", () => {
    for (const path of ["/", "/dashboard", "/salons", "/salons/abc", "/admin", "/instagramx", "/outboundfoo"]) {
      expect(instagramOnlyGuard("INSTAGRAM", "GET", path)).toEqual({ kind: "redirect", to: "/instagram" });
    }
  });
  it("refuses writes and API calls outside the section", () => {
    expect(instagramOnlyGuard("INSTAGRAM", "POST", "/salons/abc")).toEqual({ kind: "forbid" });
    expect(instagramOnlyGuard("INSTAGRAM", "GET", "/api/calendar/day")).toEqual({ kind: "forbid" });
    expect(instagramOnlyGuard("INSTAGRAM", "POST", "/api/playbook/ask")).toEqual({ kind: "forbid" });
  });
});
