import { describe, expect, it } from "vitest";
import {
  acquisitionBadge,
  classifyAcquisition,
  mergeFirstTouchAttribution,
  parseUtmFromNotes,
  sanitizeReferrer,
} from "./attribution";

describe("classifyAcquisition", () => {
  it("classifies Meta / Google / TikTok click IDs as ADS even without UTMs", () => {
    const meta = classifyAcquisition({ fbclid: "IwAR123abc" });
    expect(meta.acquisitionChannel).toBe("ADS");
    expect(meta.adClickId).toBe("fbclid:IwAR123abc");

    const google = classifyAcquisition({ gclid: "Cj0KCQ123" });
    expect(google.acquisitionChannel).toBe("ADS");
    expect(google.adClickId).toBe("gclid:Cj0KCQ123");

    const tiktok = classifyAcquisition({ ttclid: "E.C.P.123" });
    expect(tiktok.acquisitionChannel).toBe("ADS");
    expect(tiktok.adClickId).toBe("ttclid:E.C.P.123");
  });

  it("classifies paid utm_medium and paid utm_source as ADS", () => {
    expect(
      classifyAcquisition({ utmSource: "instagram", utmMedium: "paid_social", utmCampaign: "laura-q4" })
        .acquisitionChannel,
    ).toBe("ADS");
    expect(
      classifyAcquisition({ utmSource: "google", utmMedium: "cpc", utmCampaign: "brand" })
        .acquisitionChannel,
    ).toBe("ADS");
    expect(classifyAcquisition({ utmSource: "meta_ads" }).acquisitionChannel).toBe("ADS");
  });

  it("classifies non-paid UTM or external referrer as ORGANIC", () => {
    const ai = classifyAcquisition({ utmSource: "chatgpt.com" });
    expect(ai.acquisitionChannel).toBe("ORGANIC");
    expect(ai.utmSource).toBe("chatgpt.com");

    const seo = classifyAcquisition({ referrer: "https://www.google.fr/search?q=glaura+salon" });
    expect(seo.acquisitionChannel).toBe("ORGANIC");
    expect(seo.referrer).toBe("https://www.google.fr/search");
  });

  it("classifies tracked direct visits with no ad signals as ORGANIC, and untracked empty payloads as null", () => {
    expect(classifyAcquisition({ attributionTracked: true }).acquisitionChannel).toBe("ORGANIC");
    expect(classifyAcquisition({}).acquisitionChannel).toBeNull();
  });

  it("ignores internal glaura.ai referrers", () => {
    expect(sanitizeReferrer("https://glaura.ai/laura?foo=bar")).toBeNull();
    expect(sanitizeReferrer("https://pro.glaura.ai/signup")).toBeNull();
    expect(sanitizeReferrer("https://instagram.com/glaura.ai?igshid=123")).toBe("https://instagram.com/glaura.ai");
  });
});

describe("mergeFirstTouchAttribution", () => {
  it("preserves existing first-touch attribution on retries", () => {
    const patch = mergeFirstTouchAttribution(
      { acquisitionChannel: "ADS", utmSource: "meta", adClickId: "fbclid:abc" },
      classifyAcquisition({ utmSource: "seo", attributionTracked: true }),
    );
    expect(patch).toEqual({});
  });

  it("fills missing attribution on an unmeasured row and upgrades ORGANIC to ADS when adClickId arrives", () => {
    const filled = mergeFirstTouchAttribution(
      { acquisitionChannel: null },
      classifyAcquisition({ utmSource: "chatgpt.com" }),
    );
    expect(filled.acquisitionChannel).toBe("ORGANIC");
    expect(filled.utmSource).toBe("chatgpt.com");

    const upgraded = mergeFirstTouchAttribution(
      { acquisitionChannel: "ORGANIC" },
      classifyAcquisition({ gclid: "Cj0KCQ999" }),
    );
    expect(upgraded.acquisitionChannel).toBe("ADS");
    expect(upgraded.adClickId).toBe("gclid:Cj0KCQ999");
  });
});

describe("acquisitionBadge", () => {
  it("formats Ads platform labels cleanly", () => {
    expect(
      acquisitionBadge({ acquisitionChannel: "ADS", adClickId: "fbclid:123", utmCampaign: "laura-paris" }),
    ).toEqual({ channel: "ADS", label: "Ads · Meta", detail: "laura-paris" });

    expect(
      acquisitionBadge({ acquisitionChannel: "ADS", utmSource: "google", utmMedium: "cpc", utmCampaign: "agenda" }),
    ).toEqual({ channel: "ADS", label: "Ads · Google", detail: "agenda" });

    expect(
      acquisitionBadge({ acquisitionChannel: "ADS", adClickId: "ttclid:456" }),
    ).toEqual({ channel: "ADS", label: "Ads · TikTok", detail: null });
  });

  it("formats Organic source labels cleanly", () => {
    expect(acquisitionBadge({ acquisitionChannel: "ORGANIC", utmSource: "chatgpt.com" })).toEqual({
      channel: "ORGANIC",
      label: "Organique · IA (ChatGPT)",
      detail: null,
    });
    expect(
      acquisitionBadge({ acquisitionChannel: "ORGANIC", referrer: "https://www.google.fr/search" }),
    ).toEqual({ channel: "ORGANIC", label: "Organique · SEO", detail: null });
    expect(acquisitionBadge({ acquisitionChannel: "ORGANIC" })).toEqual({
      channel: "ORGANIC",
      label: "Organique · Direct",
      detail: null,
    });
    expect(acquisitionBadge({ acquisitionChannel: null })).toBeNull();
  });
});

describe("parseUtmFromNotes", () => {
  it("parses UTM lines from historical callback notes", () => {
    expect(
      parseUtmFromNotes("Demande de rappel depuis /laura.\nSource : pro-callback:/laura\nUTM : chatgpt.com"),
    ).toEqual({ utmSource: "chatgpt.com", utmMedium: null, utmCampaign: null });

    expect(
      parseUtmFromNotes("Demande de rappel depuis /pro.\nUTM : meta / paid_social / laura_paris"),
    ).toEqual({ utmSource: "meta", utmMedium: "paid_social", utmCampaign: "laura_paris" });

    expect(parseUtmFromNotes("Aucune info UTM ici")).toBeNull();
  });
});
