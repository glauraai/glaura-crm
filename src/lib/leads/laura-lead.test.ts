import { describe, expect, it } from "vitest";

import {
  detectBookingTool,
  externalRefFor,
  isBearerAuthorized,
  lauraLeadSchema,
  notesFor,
  salonNameFor,
  sourceLabelFor,
} from "./laura-lead";

describe("lauraLeadSchema", () => {
  it("requires a phone or a booking link, and the name is optional", () => {
    expect(lauraLeadSchema.safeParse({ phone: "0612345678" }).success).toBe(true);
    expect(lauraLeadSchema.safeParse({ bookingLink: "https://velvetyparis.com" }).success).toBe(true);
    expect(lauraLeadSchema.safeParse({ name: "Camille" }).success).toBe(false);
    expect(lauraLeadSchema.safeParse({ name: "Camille", phone: "  ", bookingLink: "" }).success).toBe(false);
    expect(lauraLeadSchema.safeParse({ name: "Camille", phone: "0612345678" }).success).toBe(true);
  });

  it("treats an empty name as absent and accepts null phone with a link", () => {
    const parsed = lauraLeadSchema.parse({ name: "  ", phone: null, bookingLink: "https://a.fr" });
    expect(parsed.name ?? null).toBeNull();
    expect(parsed.phone ?? null).toBeNull();
  });

  it("accepts a lead with no booking link — it is optional on the form", () => {
    const parsed = lauraLeadSchema.parse({ name: "Camille", phone: "06 12 34 56 78" });
    expect(parsed.bookingLink).toBeUndefined();
  });

  it("stores a bare Instagram handle whatever the salon typed", () => {
    const typed = lauraLeadSchema.parse({ name: "C", phone: "06", instagram: "@gg_pyvaline" });
    expect(typed.instagram).toBe("gg_pyvaline");

    const pasted = lauraLeadSchema.parse({
      name: "C",
      phone: "06",
      instagram: "https://www.instagram.com/zazen.paris/?hl=fr",
    });
    expect(pasted.instagram).toBe("zazen.paris");
  });

  it("keeps the lead when the Instagram field is unusable — the callback matters more", () => {
    const parsed = lauraLeadSchema.parse({ name: "C", phone: "06", instagram: "je n'en ai pas" });
    expect(parsed.instagram).toBeNull();
  });

  it("rejects a malformed email rather than storing junk", () => {
    expect(
      lauraLeadSchema.safeParse({ name: "C", phone: "06", email: "not-an-email" }).success,
    ).toBe(false);
  });
});

describe("detectBookingTool", () => {
  it("recognises each tool we integrate with", () => {
    expect(detectBookingTool("https://www.planity.com/studio")).toBe("PLANITY");
    expect(detectBookingTool("https://booksy.com/fr-fr/123_studio")).toBe("BOOKSY");
    expect(detectBookingTool("https://widget.treatwell.fr/salon/x")).toBe("TREATWELL");
    expect(detectBookingTool("https://www.fresha.com/a/studio")).toBe("FRESHA");
    expect(detectBookingTool("https://app.acuityscheduling.com/schedule.php")).toBe("ACUITY");
  });

  it("treats the salon's own site as SITE, and no link as NONE", () => {
    expect(detectBookingTool("https://studio-camille.fr/reserver")).toBe("SITE");
    expect(detectBookingTool(null)).toBe("NONE");
    expect(detectBookingTool(undefined)).toBe("NONE");
    expect(detectBookingTool("")).toBe("NONE");
  });

  it("keeps an unparseable entry instead of discarding it", () => {
    // The salon typed something real; losing it would lose the lead's value.
    expect(detectBookingTool("planity dot com slash studio")).toBe("SITE");
  });
});

describe("externalRefFor", () => {
  it("prefers the Airtable id so both systems point at one lead", () => {
    expect(externalRefFor({ airtableRecordId: "recABC", phone: "0612345678" })).toBe(
      "laura_lead:recABC",
    );
  });

  it("falls back to the phone, ignoring how it was spaced", () => {
    // A resubmit typed "06 12 34 56 78" vs "0612345678" must not create a
    // second salon row.
    const a = externalRefFor({ airtableRecordId: null, phone: "06 12 34 56 78" });
    const b = externalRefFor({ airtableRecordId: null, phone: "0612345678" });
    expect(a).toBe(b);
    expect(a).toBe("laura_lead_phone:0612345678");
  });
});

describe("externalRefFor (booking link)", () => {
  it("keys on the normalized URL when there is no airtable id or phone", () => {
    const a = externalRefFor({ airtableRecordId: null, phone: null, bookingLink: "http://velvetyparis.com" });
    const b = externalRefFor({ airtableRecordId: null, phone: null, bookingLink: "https://www.VelvetyParis.com/?x=1#h" });
    const c = externalRefFor({ airtableRecordId: null, phone: null, bookingLink: "https://www.velvetyparis.com/" });
    expect(a).toBe("laura_lead_url:velvetyparis.com");
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("keeps the path, minus the trailing slash, and falls back for junk", () => {
    expect(
      externalRefFor({ airtableRecordId: null, phone: null, bookingLink: "https://www.planity.com/studio-x/" }),
    ).toBe("laura_lead_url:planity.com/studio-x");
    expect(externalRefFor({ airtableRecordId: null, phone: null, bookingLink: " Not A Url " })).toBe(
      "laura_lead_url:not a url",
    );
  });
});

describe("laura_essai source", () => {
  it("uses the exact label sales filter on", () => {
    expect(sourceLabelFor({ source: "laura_essai" })).toBe("laura_essai");
  });

  it("opens the notes with the demo-request line", () => {
    expect(
      notesFor({ source: "laura_essai", utmSource: null, utmMedium: null, utmCampaign: null }).split("\n")[0],
    ).toBe("Demande d'essai Laura depuis /laura.");
  });
});

describe("salonNameFor fallbacks", () => {
  it("falls back to the booking host, then to a generic label", () => {
    expect(salonNameFor({ salon: null, name: null, bookingLink: "https://www.velvetyparis.com/x" })).toBe(
      "velvetyparis.com",
    );
    expect(salonNameFor({ salon: null, name: null, bookingLink: null })).toBe("Lead Laura");
    expect(salonNameFor({ salon: null, name: "Camille", bookingLink: "https://a.fr" })).toBe("Camille");
  });
});

describe("salonNameFor", () => {
  it("uses the salon name, falling back to the contact's", () => {
    expect(salonNameFor({ salon: "Studio Camille", name: "Camille" })).toBe("Studio Camille");
    expect(salonNameFor({ salon: null, name: "Camille" })).toBe("Camille");
    expect(salonNameFor({ salon: "   ", name: "Camille" })).toBe("Camille");
  });
});

describe("notesFor", () => {
  it("always says where the lead came from", () => {
    expect(notesFor({ source: null, utmSource: null, utmMedium: null, utmCampaign: null })).toBe(
      "Demande de rappel depuis /laura.",
    );
  });

  it("carries the attribution a commercial would want", () => {
    const notes = notesFor({
      source: "laura-page",
      utmSource: "meta",
      utmMedium: "cpc",
      utmCampaign: "laura-juillet",
    });
    expect(notes).toContain("Source : laura-page");
    expect(notes).toContain("UTM : meta / cpc / laura-juillet");
  });

  it("omits the UTM line entirely when there is none", () => {
    const notes = notesFor({
      source: "laura-page",
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
    });
    expect(notes).not.toContain("UTM");
  });
});

describe("isBearerAuthorized", () => {
  it("accepts only the exact secret", () => {
    expect(isBearerAuthorized("Bearer s3cret", "s3cret")).toBe(true);
    expect(isBearerAuthorized("Bearer wrong!", "s3cret")).toBe(false);
  });

  it("closes the endpoint when the secret is unset — never opens it", () => {
    // A missing env var must not become an unauthenticated write endpoint.
    expect(isBearerAuthorized("Bearer anything", undefined)).toBe(false);
    expect(isBearerAuthorized("Bearer anything", "")).toBe(false);
    expect(isBearerAuthorized("Bearer anything", "   ")).toBe(false);
  });

  it("rejects a missing or malformed header", () => {
    expect(isBearerAuthorized(null, "s3cret")).toBe(false);
    expect(isBearerAuthorized("", "s3cret")).toBe(false);
    expect(isBearerAuthorized("s3cret", "s3cret")).toBe(false); // no "Bearer "
    expect(isBearerAuthorized("Basic s3cret", "s3cret")).toBe(false);
  });

  it("does not throw when the presented value differs in length", () => {
    // timingSafeEqual throws on unequal lengths; the guard must catch that.
    expect(() => isBearerAuthorized("Bearer short", "a-much-longer-secret")).not.toThrow();
    expect(isBearerAuthorized("Bearer short", "a-much-longer-secret")).toBe(false);
  });
});

describe("phoneVerified", () => {
  const base = { name: "Camille", phone: "0612345678" };

  it("defaults to false, so a caller that omits it gets the safe behaviour", () => {
    // The dangerous direction is provisioning an account for an unconfirmed
    // number, so absence must never read as "verified".
    expect(lauraLeadSchema.parse(base).phoneVerified).toBe(false);
  });

  it("is carried through when the site says the code checked out", () => {
    expect(lauraLeadSchema.parse({ ...base, phoneVerified: true }).phoneVerified).toBe(true);
  });

  it("rejects a non-boolean rather than coercing it", () => {
    // "false" and 0 are both truthy-ish in the wrong hands; refuse them.
    expect(lauraLeadSchema.safeParse({ ...base, phoneVerified: "true" }).success).toBe(false);
    expect(lauraLeadSchema.safeParse({ ...base, phoneVerified: 1 }).success).toBe(false);
  });
});

describe("sourceLabelFor", () => {
  it("names the website form the lead came from", () => {
    expect(sourceLabelFor({ source: "pro-signup" })).toBe("Page /pro/creer-ma-page");
    expect(sourceLabelFor({ source: "compte-en-24h" })).toBe("Page /compte-en-24h");
    expect(sourceLabelFor({ source: "pro-callback:/pro/caisse" })).toBe("Rappel /pro/caisse");
    expect(sourceLabelFor({ source: "pro-callback:" })).toBe("Rappel /pro");
  });

  it("falls back to /laura for the Laura form and unknown sources", () => {
    expect(sourceLabelFor({ source: null })).toBe("Page /laura");
    expect(sourceLabelFor({ source: "https://glaura.ai/laura" })).toBe("Page /laura");
  });

  it("puts the form in the callback note", () => {
    expect(
      notesFor({ source: "pro-signup", utmSource: null, utmMedium: null, utmCampaign: null }).split("\n")[0],
    ).toBe("Demande de rappel depuis /pro/creer-ma-page.");
  });
});
