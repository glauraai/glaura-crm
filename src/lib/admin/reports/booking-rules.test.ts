import { describe, expect, it } from "vitest";
import {
  bookingSourceOf, collapseLauraDmHolds, isExcludedTestProvider, originBucketOf, shouldExcludeReportBooking, sourceFullLabel, statusOf, type RawBooking,
} from "./booking-rules";

const b = (o: Record<string, unknown> = {}): RawBooking => ({ id: "x", ...o });

describe("shouldExcludeReportBooking", () => {
  it("drops pending, incomplete and blocked bookings (status as number or string)", () => {
    expect(shouldExcludeReportBooking(b({ status: 0 }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: "12" }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: 4, isBlocked: true }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: 4 }))).toBe(false);
  });
  it("drops placeholder agenda blocks", () => {
    const services = [{ serviceId: " ", serviceName: "", servicePrice: 0 }];
    expect(shouldExcludeReportBooking(b({ status: 4, amount: 0, services }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: 4, amount: 10, services }))).toBe(false);
    expect(shouldExcludeReportBooking(b({ status: 4, amount: 0, services: [{ serviceId: "s", serviceName: "n", servicePrice: 0 }] }))).toBe(false);
  });
  it("drops block_ and PENDING_ transaction markers, also in arrays", () => {
    expect(shouldExcludeReportBooking(b({ status: 4, transaction_uid: "block_1" }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: 4, transaction_uid: ["ok", "pending_2"] }))).toBe(true);
    expect(shouldExcludeReportBooking(b({ status: 4, transaction_uid: "tx_1" }))).toBe(false);
  });
});

describe("isExcludedTestProvider", () => {
  it("matches by id then by email", () => {
    expect(isExcludedTestProvider(b({ service_provider_id: "TgQhaW2D3JPPgO8sYD5oioScLUG2" }))).toBe(true);
    expect(isExcludedTestProvider(b({ service_provider_id: "z", serviceProviderInfo: { email: " AhmadDev@gmail.com " } }))).toBe(true);
    expect(isExcludedTestProvider(b({ service_provider_id: "z", serviceProviderInfo: { email: "a@b.fr" } }))).toBe(false);
  });
});

describe("statusOf", () => {
  it("parses numbers and numeric strings, else -1", () => {
    expect(statusOf(b({ status: 4 }))).toBe(4);
    expect(statusOf(b({ status: "5" }))).toBe(5);
    expect(statusOf(b({ status: "4.0" }))).toBe(-1);
    expect(statusOf(b({}))).toBe(-1);
  });
});

describe("bookingSourceOf", () => {
  it("handles DM, app, manual, concierge and unknown origins", () => {
    expect(bookingSourceOf(b({ bookingOrigin: "whatsapp_dm" }))).toBe("lauraWhatsapp");
    expect(bookingSourceOf(b({ bookingOrigin: "instagram_dm" }))).toBe("laura");
    expect(bookingSourceOf(b({ bookingOrigin: "website", instagramDm: {} }))).toBe("laura");
    expect(bookingSourceOf(b())).toBe("app");
    expect(bookingSourceOf(b({ bookingOrigin: "app" }))).toBe("app");
    expect(bookingSourceOf(b({ bookingOrigin: "panelManual" }))).toBe("manual");
    expect(bookingSourceOf(b({ bookingOrigin: "appManual" }))).toBe("manual");
    expect(bookingSourceOf(b({ bookingOrigin: "concierge" }))).toBe("concierge");
    expect(bookingSourceOf(b({ bookingOrigin: "weird" }))).toBe("other");
  });
  const web = (o: Record<string, unknown>) => bookingSourceOf(b({ bookingOrigin: "website", ...o }));
  it("classifies website bookings", () => {
    expect(web({ rwgToken: "abc" })).toBe("google");
    expect(web({ acquisition: { landingSearch: "?a=1&rwg_token=zz" } })).toBe("google");
    expect(web({ acquisitionChannel: "instagram" })).toBe("instagram");
    expect(web({ acquisition: { channel: "facebook" } })).toBe("facebook");
    expect(web({ acquisitionChannel: "tiktok" })).toBe("tiktok");
    expect(web({ acquisitionChannel: "glaura_campaign" })).toBe("glauraCampaign");
    expect(web({ acquisitionChannel: "salon_campaign" })).toBe("salonCampaign");
    expect(web({ acquisitionChannel: "google" })).toBe("google");
  });
  it("falls back to click id, then touch", () => {
    const click = "a".repeat(20);
    expect(web({ marketingClickId: click, utmCampaign: "Abcdefghij0123456789" })).toBe("salonCampaign");
    expect(web({ marketingClickId: click, utmCampaign: "winback" })).toBe("glauraCampaign");
    expect(web({ marketingClickId: "short", bookingAcquisitionSource: "provider" })).toBe("ownWebsite");
    expect(web({ acquisition: { touch: "provider" } })).toBe("ownWebsite");
    expect(web({})).toBe("marketplace");
  });
  it("labels with the group", () => {
    expect(sourceFullLabel("laura")).toBe("Salon · Insta DM");
    expect(sourceFullLabel("other")).toBe("Inconnue");
  });
});

describe("originBucketOf", () => {
  it("uses the raw origin; null origin lands in other", () => {
    expect(originBucketOf(b())).toBe("other");
    expect(originBucketOf(b({ bookingOrigin: "website" }))).toBe("website");
    expect(originBucketOf(b({ bookingOrigin: "instagram_dm" }))).toBe("other");
  });
});

describe("collapseLauraDmHolds", () => {
  const dm = (id: string, status: number, createdAt: number, over: Record<string, unknown> = {}): RawBooking =>
    ({ id, status, createdAt, service_provider_id: "p", bookingOrigin: "instagram_dm", instagramDm: { threadId: "t", date: "2026-12-20", time: "10:00" }, ...over });

  it("collapses retries of one slot to one hold, validated wins", () => {
    expect(collapseLauraDmHolds([dm("1", 12, 1), dm("2", 12, 2), dm("3", 4, 3)])).toEqual({ total: 1, pending: 0, validated: 1, cancelled: 0 });
  });
  it("cancelled beats pending; pending counted once", () => {
    expect(collapseLauraDmHolds([dm("1", 12, 1), dm("2", 2, 2)])).toEqual({ total: 1, pending: 0, validated: 0, cancelled: 1 });
    expect(collapseLauraDmHolds([dm("1", 12, 1), dm("2", 12, 2)])).toEqual({ total: 1, pending: 1, validated: 0, cancelled: 0 });
  });
  it("drops a dead hold superseded by a later paid slot in the same thread", () => {
    const dead = dm("1", 12, 1);
    const paid = dm("2", 4, 5, { instagramDm: { threadId: "t", date: "2026-12-21", time: "11:00" } });
    expect(collapseLauraDmHolds([dead, paid])).toEqual({ total: 1, pending: 0, validated: 1, cancelled: 0 });
  });
  it("keeps a pending hold when the paid booking came before it, or createdAt is unreadable", () => {
    const paidFirst = dm("2", 4, 1, { instagramDm: { threadId: "t", date: "2026-12-21", time: "11:00" } });
    expect(collapseLauraDmHolds([dm("1", 12, 5), paidFirst]).pending).toBe(1);
    const noDate = dm("1", 12, 1, { createdAt: undefined });
    expect(collapseLauraDmHolds([noDate, dm("2", 4, 5, { instagramDm: { threadId: "t", date: "d2", time: "t2" } })]).pending).toBe(1);
  });
  it("never merges bookings missing hold fields", () => {
    const solo = (id: string) => ({ id, status: 12, createdAt: 1, service_provider_id: "p", instagramDm: { threadId: "t" } }) as RawBooking;
    expect(collapseLauraDmHolds([solo("a"), solo("b")]).total).toBe(2);
  });
});
