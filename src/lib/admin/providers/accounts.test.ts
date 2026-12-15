import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "SERVER_TS" } }));
const update = vi.fn();
const auth = { getUser: vi.fn(), getUserByEmail: vi.fn(), updateUser: vi.fn(), generatePasswordResetLink: vi.fn() };
vi.mock("@/lib/firebase-admin", () => ({
  getAuth: () => auth,
  getDb: () => ({ collection: () => ({ doc: () => ({ update: (...a: unknown[]) => update(...a) }) }) }),
}));
const getProviderProfile = vi.fn();
vi.mock("./detail", () => ({ getProviderProfile: (u: string) => getProviderProfile(u) }));

import { changeProviderEmail, createPasswordResetLink, setBillingExempt, updateProviderProfile } from "./accounts";

const notFound = Object.assign(new Error("nf"), { code: "auth/user-not-found" });

beforeEach(() => {
  update.mockReset(); getProviderProfile.mockReset();
  for (const m of Object.values(auth)) m.mockReset();
  getProviderProfile.mockResolvedValue({ email: "old@x.fr" });
});

describe("guards", () => {
  it("refuses non-provider uids", async () => {
    getProviderProfile.mockResolvedValue(null);
    expect((await updateProviderProfile("u", { name: "a", companyName: "b", phone: "", countryCode: "+33", address: "" })).ok).toBe(false);
    expect((await changeProviderEmail("u", "a@b.fr")).ok).toBe(false);
    expect((await createPasswordResetLink("u")).ok).toBe(false);
    expect((await setBillingExempt("u", true)).ok).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("updateProviderProfile", () => {
  it("writes only the profile fields (no email, no spLocation)", async () => {
    await updateProviderProfile("u", { name: "a", companyName: "b", phone: "1", countryCode: "+33", address: "x" });
    expect(update).toHaveBeenCalledWith({ name: "a", companyName: "b", phone: "1", countryCode: "+33", address: "x", updated_at: "SERVER_TS" });
  });
});

describe("changeProviderEmail", () => {
  it("updates Auth (unverified) then userProfile", async () => {
    auth.getUser.mockResolvedValue({ email: "old@x.fr" });
    auth.getUserByEmail.mockRejectedValue(notFound);
    const r = await changeProviderEmail("u", "new@x.fr");
    expect(r).toEqual({ ok: true, data: { oldEmail: "old@x.fr" } });
    expect(auth.updateUser).toHaveBeenCalledWith("u", { email: "new@x.fr", emailVerified: false });
    expect(update).toHaveBeenCalledWith({ email: "new@x.fr" });
  });
  it("rejects an email owned by another account", async () => {
    auth.getUser.mockResolvedValue({ email: "old@x.fr" });
    auth.getUserByEmail.mockResolvedValue({ uid: "someone-else" });
    const r = await changeProviderEmail("u", "taken@x.fr");
    expect(r.ok).toBe(false);
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
  it("only syncs the profile when Auth already has the email", async () => {
    auth.getUser.mockResolvedValue({ email: "NEW@x.fr" });
    await changeProviderEmail("u", "new@x.fr");
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({ email: "new@x.fr" });
  });
});

describe("createPasswordResetLink", () => {
  it("builds the link from the Auth email", async () => {
    auth.getUser.mockResolvedValue({ email: "a@b.fr" });
    auth.generatePasswordResetLink.mockResolvedValue("https://reset/x");
    expect(await createPasswordResetLink("u")).toEqual({ ok: true, data: { link: "https://reset/x", email: "a@b.fr" } });
    expect(auth.generatePasswordResetLink).toHaveBeenCalledWith("a@b.fr");
  });
  it("fails when the account has no email", async () => {
    auth.getUser.mockResolvedValue({ email: undefined });
    expect((await createPasswordResetLink("u")).ok).toBe(false);
  });
});

describe("setBillingExempt", () => {
  it("writes the flag directly", async () => {
    await setBillingExempt("u", true);
    expect(update).toHaveBeenCalledWith({ billingExempt: true });
  });
});
