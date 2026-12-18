import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ profile: vi.fn(), vault: vi.fn(), fetch: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { instagramAccount: { findFirst: state.account } } }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: () => ({ collection: (name: string) => ({ doc: () => ({ get: name === "instagramCredentials" ? state.vault : state.profile }) }) }) }));
import { inboxConfig, metaRequest } from "./client";
beforeEach(() => {
  vi.stubEnv("CRM_INSTAGRAM_PROVIDER_ID", "glaura-provider");
  state.profile.mockResolvedValue({ exists: true, data: () => ({ instagramConnected: true, instagramUsername: "glaura.app", instagramUserId: "ig-id" }) });
  state.vault.mockResolvedValue({ exists: true, data: () => ({ accessToken: "private-vault-token", instagramUserId: "ig-id" }) });
  state.fetch.mockReset(); vi.stubGlobal("fetch", state.fetch);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("reuses the Glaura provider’s managed Instagram Login token and host", async () => {
  const config = await inboxConfig();
  expect(config).toMatchObject({ accountId: "ig-id", token: "private-vault-token", host: "graph.instagram.com" });
});
it("refuses to expose another salon’s connection through the CRM", async () => {
  state.profile.mockResolvedValue({ exists: true, data: () => ({ instagramConnected: true, instagramUsername: "other.salon" }) });
  expect(await inboxConfig()).toBeNull();
});
it("keeps working after the Glaura account is renamed (glaura.app → glaura.pro)", async () => {
  state.profile.mockResolvedValue({ exists: true, data: () => ({ instagramConnected: true, instagramUsername: "glaura.pro", instagramUserId: "ig-id" }) });
  expect(await inboxConfig()).toMatchObject({ accountId: "ig-id", username: "glaura.pro" });
});
it("pins the account by its stable Instagram id when CRM_INSTAGRAM_ACCOUNT_ID is set, whatever the username", async () => {
  vi.stubEnv("CRM_INSTAGRAM_ACCOUNT_ID", "ig-id");
  state.profile.mockResolvedValue({ exists: true, data: () => ({ instagramConnected: true, instagramUsername: "any.new.name", instagramUserId: "ig-id" }) });
  expect(await inboxConfig()).toMatchObject({ accountId: "ig-id" });
  vi.stubEnv("CRM_INSTAGRAM_ACCOUNT_ID", "another-id");
  expect(await inboxConfig()).toBeNull();
});
it("rejects disconnected or managed-placeholder-only credentials", async () => {
  state.vault.mockResolvedValue({ data: () => ({ accessToken: "__managed__" }) });
  expect(await inboxConfig()).toBeNull();
});
it("reads renewed credentials from the vault rather than caching an old token", async () => {
  expect((await inboxConfig())?.token).toBe("private-vault-token");
  state.vault.mockResolvedValue({ data: () => ({ accessToken: "renewed-token" }) });
  expect((await inboxConfig())?.token).toBe("renewed-token");
});
it("uses authorization headers on Instagram Graph and never puts tokens in URLs", async () => {
  state.fetch.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
  await metaRequest("ig-id/conversations?platform=instagram");
  expect(state.fetch.mock.calls[0][0].hostname).toBe("graph.instagram.com");
  expect(state.fetch.mock.calls[0][0].href).not.toContain("private-vault-token");
  expect(state.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer private-vault-token");
});

describe("rep accounts (crm_ keys)", () => {
  const account = { userId: "u1", providerKey: "crm_u1", status: "active", username: "Rep.Beauty", instagramUserId: "ig-u", igBusinessId: "ig-b" };
  beforeEach(() => { state.account.mockReset(); state.account.mockResolvedValue(account); state.vault.mockResolvedValue({ data: () => ({ accessToken: "rep-token", instagramUserId: "ig-u" }) }); });
  it("reads the token from the vault and identity from Postgres, without the glaura username guard", async () => {
    const config = await inboxConfig("crm_u1");
    expect(config).toMatchObject({ token: "rep-token", accountId: "ig-u", providerId: "crm_u1", providerKey: "crm_u1", ownerUserId: "u1", host: "graph.instagram.com", username: "rep.beauty" });
    expect(config?.ownerIds).toEqual(expect.arrayContaining(["ig-u", "ig-b"]));
    expect(state.account).toHaveBeenCalledWith({ where: { providerKey: "crm_u1", status: "active" } });
  });
  it("returns null for invalid, disconnected or unknown accounts and managed tokens", async () => {
    state.account.mockResolvedValue(null);
    expect(await inboxConfig("crm_u1")).toBeNull();
    state.account.mockResolvedValue(account); state.vault.mockResolvedValue({ data: () => ({ accessToken: "__managed__" }) });
    expect(await inboxConfig("crm_u1")).toBeNull();
  });
  it("also works when CRM_INSTAGRAM_PROVIDER_ID itself is a crm_ key", async () => {
    vi.stubEnv("CRM_INSTAGRAM_PROVIDER_ID", "crm_u1");
    expect(await inboxConfig()).toMatchObject({ providerKey: "crm_u1", ownerUserId: "u1" });
  });
  it("keeps the main account untouched when no key is given", async () => {
    state.vault.mockResolvedValue({ exists: true, data: () => ({ accessToken: "private-vault-token", instagramUserId: "ig-id" }) });
    expect(await inboxConfig()).toMatchObject({ accountId: "ig-id", providerId: "glaura-provider", providerKey: null, ownerUserId: null });
    expect(state.account).not.toHaveBeenCalled();
  });
});
