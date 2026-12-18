import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ upsert: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { instagramAccount: { upsert: db.upsert, updateMany: db.updateMany } } }));
import { buildAuthorizeUrl, connectAccount, disconnectAccount, handleInstagramCallback } from "./connect";
import { issueState } from "./connect-state";

const fetchMock = vi.fn();
const ok = { username: "rep.beauty", igBusinessId: "ig-biz", instagramUserId: "ig-user", scopes: ["instagram_business_basic"], tokenExpiresAt: "2027-02-01T00:00:00.000Z" };
beforeEach(() => {
  vi.stubEnv("INSTAGRAM_APP_ID", "app-123"); vi.stubEnv("CRM_INSTAGRAM_SECRET", "s3cret"); vi.stubEnv("GLAURA_API_URL", "https://api.test");
  fetchMock.mockReset(); db.upsert.mockReset(); db.updateMany.mockReset(); vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

describe("authorize URL", () => {
  it("uses the env app id, forces reauth and asks for messaging scopes only", () => {
    const url = new URL(buildAuthorizeUrl("st", false));
    expect(url.origin + url.pathname).toBe("https://api.instagram.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("app-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://crm.glaura.ai/instagram/callback");
    expect(url.searchParams.get("force_reauth")).toBe("true");
    expect(url.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_messages");
  });
  it("adds the comments scope on request and honours the redirect env", () => {
    vi.stubEnv("CRM_INSTAGRAM_REDIRECT_URI", "http://localhost:3102/instagram/callback");
    const url = new URL(buildAuthorizeUrl("st", true));
    expect(url.searchParams.get("scope")).toContain("instagram_business_manage_comments");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3102/instagram/callback");
  });
  it("refuses to build a URL without INSTAGRAM_APP_ID", () => {
    vi.stubEnv("INSTAGRAM_APP_ID", "");
    expect(() => buildAuthorizeUrl("st", false)).toThrow();
  });
});

describe("connectAccount", () => {
  it("calls the backend with the secret and stores the identity but never a token", async () => {
    fetchMock.mockResolvedValue(reply(200, { ...ok, accessToken: "LEAK" }));
    await connectAccount("u1", "code-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.test/crm/instagram/connect");
    expect(init.headers["X-Crm-Secret"]).toBe("s3cret");
    expect(JSON.parse(init.body)).toEqual({ crmUserId: "u1", code: "code-1", redirectUri: "https://crm.glaura.ai/instagram/callback" });
    const args = JSON.stringify(db.upsert.mock.calls[0][0]);
    expect(args).not.toContain("LEAK"); expect(args).not.toMatch(/accessToken/i);
    expect(db.upsert.mock.calls[0][0].create).toMatchObject({ userId: "u1", providerKey: "crm_u1", igBusinessId: "ig-biz", username: "rep.beauty", status: "active" });
  });
  it.each([
    [409, { error: "ALREADY_CONNECTED_ELSEWHERE" }, "déjà connecté"],
    [422, { error: "NOT_PROFESSIONAL" }, "professionnel"],
    [500, {}, "réessaie"],
  ])("maps backend %s to a French message", async (status, body, fragment) => {
    fetchMock.mockResolvedValue(reply(status, body));
    await expect(connectAccount("u1", "c")).rejects.toThrow(new RegExp(fragment, "i"));
    expect(db.upsert).not.toHaveBeenCalled();
  });
});

describe("disconnectAccount", () => {
  it("calls the backend then marks the account disconnected", async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true }));
    await disconnectAccount("u1");
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.test/crm/instagram/disconnect");
    expect(db.updateMany).toHaveBeenCalledWith({ where: { userId: "u1" }, data: { status: "disconnected", lastError: null } });
  });
});

describe("callback handling", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const run = (userId: string, query: Record<string, string>, cookie?: string) => handleInstagramCallback({ userId, params: new URLSearchParams(query), cookie, now });
  it("rejects a state mismatch without calling the backend", async () => {
    const { cookie } = issueState("u1", now);
    const result = await run("u1", { code: "c", state: "bad" }, cookie);
    expect(result.redirectTo).toContain("/instagram/compte?error="); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects a state issued to another user", async () => {
    const { state, cookie } = issueState("u1", now);
    const result = await run("u2", { code: "c", state }, cookie);
    expect(result.redirectTo).toContain("error="); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects an expired state", async () => {
    const { state, cookie } = issueState("u1", new Date(now.getTime() - 11 * 60_000));
    expect((await run("u1", { code: "c", state }, cookie)).redirectTo).toContain("error="); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("maps Meta access_denied to a French message", async () => {
    const { state, cookie } = issueState("u1", now);
    const result = await run("u1", { error: "access_denied", state }, cookie);
    expect(decodeURIComponent(result.redirectTo)).toContain("annulé"); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("connects on success and redirects with a success flag", async () => {
    const { state, cookie } = issueState("u1", now);
    fetchMock.mockResolvedValue(reply(200, ok));
    const result = await run("u1", { code: "c#_", state }, cookie);
    expect(result.redirectTo).toBe("/instagram/compte?connected=1"); expect(db.upsert).toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).code).toBe("c");
  });
  it("surfaces ALREADY_CONNECTED_ELSEWHERE", async () => {
    const { state, cookie } = issueState("u1", now);
    fetchMock.mockResolvedValue(reply(409, { error: "ALREADY_CONNECTED_ELSEWHERE" }));
    expect(decodeURIComponent((await run("u1", { code: "c", state }, cookie)).redirectTo)).toContain("déjà connecté");
  });
});
