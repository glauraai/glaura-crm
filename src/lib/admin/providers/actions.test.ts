import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { requireAdmin, logAdminAction, revalidatePath, redirect, accounts, calls, getProviderProfile, loadEmployeeAccesses, requestStripeOfferLink } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  logAdminAction: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
  accounts: { updateProviderProfile: vi.fn(), changeProviderEmail: vi.fn(), createPasswordResetLink: vi.fn(), setBillingExempt: vi.fn() },
  calls: {
    activateProvider: vi.fn(), cancelPlanChange: vi.fn(), cancelSubscription: vi.fn(), deleteProvider: vi.fn(), duplicateProvider: vi.fn(),
    manageEmployeeAccess: vi.fn(), schedulePlanChange: vi.fn(), setUserPassword: vi.fn(),
  },
  getProviderProfile: vi.fn(),
  loadEmployeeAccesses: vi.fn(),
  requestStripeOfferLink: vi.fn(),
}));

vi.mock("@/lib/access", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("../audit", () => ({ logAdminAction: (e: unknown) => logAdminAction(e) }));
vi.mock("next/cache", async () => ({ revalidatePath: (p: string) => revalidatePath(p), updateTag: (await import("@/test/next-cache-mock")).nextCacheMock.module.updateTag }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
vi.mock("./accounts", () => accounts);
vi.mock("./gateway-calls", () => calls);
vi.mock("./detail", () => ({ getProviderProfile: (u: string) => getProviderProfile(u), loadEmployeeAccesses: (u: string) => loadEmployeeAccesses(u) }));
vi.mock("@/lib/pricing/offer-link", () => ({ requestStripeOfferLink: (i: unknown) => requestStripeOfferLink(i) }));

import { nextCacheMock } from "@/test/next-cache-mock";
import * as actions from "./actions";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const auditEntry = () => logAdminAction.mock.calls.at(-1)![0] as Record<string, unknown>;
const PASSWORD = "S3cret-Passw0rd!";

beforeEach(() => {
  nextCacheMock.reset();
  for (const m of [requireAdmin, logAdminAction, revalidatePath, redirect, getProviderProfile, loadEmployeeAccesses, requestStripeOfferLink, ...Object.values(accounts), ...Object.values(calls)]) m.mockReset();
  requireAdmin.mockResolvedValue({ id: "admin1", email: "admin@glaura.ai" });
  getProviderProfile.mockResolvedValue({ companyName: "Chez Léa", stripeSubscriptionIsLive: true });
  redirect.mockImplementation((to: string) => { throw new Error(`REDIRECT:${to}`); });
});

describe("every action requires an admin", () => {
  const cases: Array<[string, (p: null, f: FormData) => Promise<unknown>]> = [
    ["editProviderProfile", actions.editProviderProfile], ["changeProviderEmailAction", actions.changeProviderEmailAction],
    ["generateResetLink", actions.generateResetLink], ["setProviderPassword", actions.setProviderPassword],
    ["manageEmployeeAccessAction", actions.manageEmployeeAccessAction], ["setProviderActive", actions.setProviderActive],
    ["duplicateProviderAction", actions.duplicateProviderAction], ["deleteProviderAction", actions.deleteProviderAction],
    ["setBillingExemptAction", actions.setBillingExemptAction], ["cancelSubscriptionAction", actions.cancelSubscriptionAction],
    ["schedulePlanChangeAction", actions.schedulePlanChangeAction], ["cancelPlanChangeAction", actions.cancelPlanChangeAction],
    ["createOfferLinkAction", actions.createOfferLinkAction],
  ];
  it.each(cases)("%s calls requireAdmin first and does nothing when it throws", async (_n, fn) => {
    requireAdmin.mockRejectedValue(new Error("Accès réservé à l’administration."));
    await expect(fn(null, fd({ providerId: "u" }))).rejects.toThrow("Accès réservé");
    expect(requireAdmin).toHaveBeenCalledTimes(1);
    expect(logAdminAction).not.toHaveBeenCalled();
    for (const m of [...Object.values(accounts), ...Object.values(calls)]) expect(m).not.toHaveBeenCalled();
  });
});

describe("loadEmployeeAccessAction", () => {
  it("requires an admin and does not load anything otherwise", async () => {
    requireAdmin.mockRejectedValue(new Error("Accès réservé à l’administration."));
    await expect(actions.loadEmployeeAccessAction("u1")).rejects.toThrow("Accès réservé");
    expect(loadEmployeeAccesses).not.toHaveBeenCalled();
  });
  it("rejects an invalid provider id without loading", async () => {
    expect(await actions.loadEmployeeAccessAction("  ")).toMatchObject({ ok: false });
    expect(await actions.loadEmployeeAccessAction("x".repeat(200))).toMatchObject({ ok: false });
    expect(loadEmployeeAccesses).not.toHaveBeenCalled();
  });
  it("returns the accesses for a trimmed id", async () => {
    loadEmployeeAccesses.mockResolvedValue({ ok: true, items: [{ id: "a", email: "e@x.fr", enabled: true }] });
    expect(await actions.loadEmployeeAccessAction(" u1 ")).toEqual({ ok: true, items: [{ id: "a", email: "e@x.fr", enabled: true }] });
    expect(loadEmployeeAccesses).toHaveBeenCalledWith("u1");
  });
  it("turns an unexpected failure into an error result", async () => {
    loadEmployeeAccesses.mockRejectedValue(new Error("boom"));
    expect(await actions.loadEmployeeAccessAction("u1")).toMatchObject({ ok: false });
  });
});

describe("pipeline", () => {
  it("audits and revalidates on success", async () => {
    accounts.updateProviderProfile.mockResolvedValue({ ok: true, data: undefined });
    const r = await actions.editProviderProfile(null, fd({ providerId: "u1", name: "Léa", companyName: "Chez Léa" }));
    expect(r).toMatchObject({ ok: true });
    expect(accounts.updateProviderProfile).toHaveBeenCalledWith("u1", { name: "Léa", companyName: "Chez Léa", phone: "", countryCode: "+33", address: "" });
    expect(auditEntry()).toMatchObject({ actorId: "admin1", actorEmail: "admin@glaura.ai", action: "provider.edit_profile", targetType: "provider", targetId: "u1", ok: true });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/prestataires/u1");
    expect(nextCacheMock.updateTag.mock.calls.map((c) => c[0])).toEqual(["admin:providers", "admin:counts", "admin:subscriptions"]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/prestataires");
  });

  it("audits a validation failure without running anything", async () => {
    const r = await actions.changeProviderEmailAction(null, fd({ providerId: "u1", email: "nope" }));
    expect(r).toMatchObject({ ok: false });
    expect(accounts.changeProviderEmail).not.toHaveBeenCalled();
    expect(auditEntry()).toMatchObject({ action: "provider.change_email", targetId: "u1", ok: false });
  });

  it("audits a backend failure and returns the error", async () => {
    calls.activateProvider.mockResolvedValue({ ok: false, error: "Erreur passerelle (500)." });
    const r = await actions.setProviderActive(null, fd({ providerId: "u1", enable: "false", confirm: "on" }));
    expect(r).toEqual({ ok: false, message: "Erreur passerelle (500)." });
    expect(auditEntry()).toMatchObject({ ok: false, error: "Erreur passerelle (500).", payload: { enable: false } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("audits and reports an unexpected exception", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    accounts.setBillingExempt.mockRejectedValue(new Error("firestore down"));
    const r = await actions.setBillingExemptAction(null, fd({ providerId: "u1", value: "true" }));
    expect(r).toMatchObject({ ok: false });
    expect(auditEntry()).toMatchObject({ ok: false });
    spy.mockRestore();
  });

  it("refuses to deactivate without confirmation", async () => {
    const r = await actions.setProviderActive(null, fd({ providerId: "u1", enable: "false" }));
    expect(r).toMatchObject({ ok: false });
    expect(calls.activateProvider).not.toHaveBeenCalled();
  });
});

describe("secrets never reach the audit log", () => {
  it("set password", async () => {
    calls.setUserPassword.mockResolvedValue({ ok: true, data: {} });
    const r = await actions.setProviderPassword(null, fd({ providerId: "u1", newPassword: PASSWORD, confirm: "on" }));
    expect(r).toMatchObject({ ok: true });
    expect(calls.setUserPassword).toHaveBeenCalledWith({ providerId: "u1", newPassword: PASSWORD });
    expect(JSON.stringify(logAdminAction.mock.calls)).not.toContain(PASSWORD);
  });

  it("employee access create / update, also on failure", async () => {
    calls.manageEmployeeAccess.mockResolvedValue({ ok: false, error: "Email already in use" });
    await actions.manageEmployeeAccessAction(null, fd({ providerId: "u1", action: "create", email: "e@x.fr", password: PASSWORD }));
    expect(auditEntry()).toMatchObject({ ok: false, payload: { operation: "create", email: "e@x.fr", passwordChanged: true } });
    expect(JSON.stringify(logAdminAction.mock.calls)).not.toContain(PASSWORD);
  });

  it("duplicate", async () => {
    calls.duplicateProvider.mockResolvedValue({ ok: true, data: { data: { newUid: "new1" } } });
    await expect(actions.duplicateProviderAction(null, fd({ providerId: "u1", email: "n@x.fr", password: PASSWORD, name: "A", businessName: "B", duplicateAgents: "on" })))
      .rejects.toThrow("REDIRECT:/admin/prestataires/new1");
    expect(calls.duplicateProvider).toHaveBeenCalledWith(expect.objectContaining({ providerId: "u1", duplicateAgents: true }));
    expect(auditEntry()).toMatchObject({ ok: true, action: "provider.duplicate" });
    expect(JSON.stringify(logAdminAction.mock.calls)).not.toContain(PASSWORD);
  });

  it("reset link is returned to the caller but not audited", async () => {
    accounts.createPasswordResetLink.mockResolvedValue({ ok: true, data: { link: "https://reset.example/abc", email: "a@b.fr" } });
    const r = await actions.generateResetLink(null, fd({ providerId: "u1" }));
    expect(r).toMatchObject({ ok: true, secret: "https://reset.example/abc" });
    expect(JSON.stringify(logAdminAction.mock.calls)).not.toContain("reset.example");
  });

  it("offer link is returned but not audited", async () => {
    requestStripeOfferLink.mockResolvedValue({ ok: true, url: "https://checkout.stripe.com/pay/x", syncExcludedFromStripe: false });
    const r = await actions.createOfferLinkAction(null, fd({ providerId: "u1", planCode: "salon_v3", cadence: "MONTHLY" }));
    expect(r).toMatchObject({ ok: true, secret: "https://checkout.stripe.com/pay/x" });
    expect(requestStripeOfferLink).toHaveBeenCalledWith(expect.objectContaining({ providerId: "u1", planCode: "salon_v3", lauraChannels: null }));
    expect(JSON.stringify(logAdminAction.mock.calls)).not.toContain("checkout.stripe.com");
  });
});

describe("delete", () => {
  it("requires the typed company name, checked server-side", async () => {
    const r = await actions.deleteProviderAction(null, fd({ providerId: "u1", confirmName: "Autre" }));
    expect(r).toMatchObject({ ok: false });
    expect(calls.deleteProvider).not.toHaveBeenCalled();
    expect(auditEntry()).toMatchObject({ ok: false, action: "provider.delete" });
  });
  it("deletes and redirects to the list", async () => {
    calls.deleteProvider.mockResolvedValue({ ok: true, data: {} });
    await expect(actions.deleteProviderAction(null, fd({ providerId: "u1", confirmName: " Chez Léa " }))).rejects.toThrow("REDIRECT:/admin/prestataires");
    expect(calls.deleteProvider).toHaveBeenCalledWith({ providerId: "u1" });
    expect(auditEntry()).toMatchObject({ ok: true });
  });
});

describe("billing", () => {
  it("cancel subscription needs confirmation and forwards the stored stripe mode", async () => {
    expect(await actions.cancelSubscriptionAction(null, fd({ providerId: "u1" }))).toMatchObject({ ok: false });
    expect(calls.cancelSubscription).not.toHaveBeenCalled();
    calls.cancelSubscription.mockResolvedValue({ ok: true, data: {} });
    await actions.cancelSubscriptionAction(null, fd({ providerId: "u1", confirm: "on" }));
    expect(calls.cancelSubscription).toHaveBeenCalledWith({ providerId: "u1", isStripeLive: true });
  });
  it("schedule plan change rejects legacy plan codes", async () => {
    expect(await actions.schedulePlanChangeAction(null, fd({ providerId: "u1", planCode: "pro_yearly" }))).toMatchObject({ ok: false });
    calls.schedulePlanChange.mockResolvedValue({ ok: true, data: {} });
    await actions.schedulePlanChangeAction(null, fd({ providerId: "u1", planCode: "salon_v3" }));
    expect(calls.schedulePlanChange).toHaveBeenCalledWith({ providerId: "u1", planCode: "salon_v3", isStripeLive: true });
  });
  it("cancel plan change omits an unknown stripe mode", async () => {
    getProviderProfile.mockResolvedValue({});
    calls.cancelPlanChange.mockResolvedValue({ ok: true, data: {} });
    await actions.cancelPlanChangeAction(null, fd({ providerId: "u1" }));
    expect(calls.cancelPlanChange).toHaveBeenCalledWith({ providerId: "u1", isStripeLive: null });
  });
  it("billing exempt writes the boolean", async () => {
    accounts.setBillingExempt.mockResolvedValue({ ok: true, data: undefined });
    await actions.setBillingExemptAction(null, fd({ providerId: "u1", value: "true" }));
    expect(accounts.setBillingExempt).toHaveBeenCalledWith("u1", true);
  });
});

describe("cache invalidation", () => {
  it("does not touch the cache when the action fails", async () => {
    accounts.updateProviderProfile.mockResolvedValue({ ok: false, error: "nope" });
    await actions.editProviderProfile(null, fd({ providerId: "u1", name: "Léa", companyName: "Chez Léa" }));
    expect(nextCacheMock.updateTag).not.toHaveBeenCalled();
  });
});
