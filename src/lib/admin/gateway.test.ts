import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const createCustomToken = vi.fn(async () => "custom");
vi.mock("@/lib/firebase-admin", () => ({ getAuth: () => ({ createCustomToken }) }));

import { adminGatewayFetch, resetGatewayTokenCache, resolveBillingAdminToken } from "./gateway";

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("gateway client", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    resetGatewayTokenCache();
    createCustomToken.mockClear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("GLAURA_BILLING_ADMIN_TOKEN", "");
    vi.stubEnv("FIREBASE_WEB_API_KEY", "key");
    vi.stubEnv("GLAURA_BILLING_ADMIN_UID", "uid");
    vi.stubEnv("GLAURA_GATEWAY_URL", "https://gw.test/");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("prefers the static token", async () => {
    vi.stubEnv("GLAURA_BILLING_ADMIN_TOKEN", " static ");
    expect(await resolveBillingAdminToken()).toBe("static");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null without configuration", async () => {
    vi.stubEnv("FIREBASE_WEB_API_KEY", "");
    expect(await resolveBillingAdminToken()).toBeNull();
  });

  it("caches the exchanged ID token", async () => {
    fetchMock.mockResolvedValue(jsonRes({ idToken: "id1", expiresIn: "3600" }));
    expect(await resolveBillingAdminToken()).toBe("id1");
    expect(await resolveBillingAdminToken()).toBe("id1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refreshes a token close to expiry", async () => {
    fetchMock.mockResolvedValue(jsonRes({ idToken: "id1", expiresIn: "120" }));
    await resolveBillingAdminToken();
    fetchMock.mockResolvedValue(jsonRes({ idToken: "id2", expiresIn: "3600" }));
    expect(await resolveBillingAdminToken()).toBe("id2");
  });

  it("returns null when the exchange fails", async () => {
    fetchMock.mockResolvedValue(jsonRes({}, 400));
    expect(await resolveBillingAdminToken()).toBeNull();
  });

  it("fails clearly when unauthenticated", async () => {
    vi.stubEnv("FIREBASE_WEB_API_KEY", "");
    const r = await adminGatewayFetch("/x");
    expect(r.ok).toBe(false);
  });

  it("calls the gateway with bearer token and query", async () => {
    vi.stubEnv("GLAURA_BILLING_ADMIN_TOKEN", "tok");
    fetchMock.mockResolvedValue(jsonRes({ a: 1 }));
    const r = await adminGatewayFetch<{ a: number }>("/adminProviderMetrics", { query: { from: "2026-01-01", skip: undefined } });
    expect(r).toEqual({ ok: true, data: { a: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://gw.test/adminProviderMetrics?from=2026-01-01");
    expect(init.headers.authorization).toBe("Bearer tok");
    expect(init.method).toBe("GET");
  });

  it("maps HTTP errors to French messages with status", async () => {
    vi.stubEnv("GLAURA_BILLING_ADMIN_TOKEN", "tok");
    fetchMock.mockResolvedValue(jsonRes({ message: "boom" }, 500));
    const r = await adminGatewayFetch("/x");
    expect(r).toEqual({ ok: false, status: 500, error: "Erreur passerelle (500) : boom" });
  });

  it("maps network errors", async () => {
    vi.stubEnv("GLAURA_BILLING_ADMIN_TOKEN", "tok");
    fetchMock.mockRejectedValue(new Error("down"));
    const r = await adminGatewayFetch("/x", { method: "POST", body: { a: 1 } });
    expect(r).toEqual({ ok: false, error: "Erreur réseau vers la passerelle." });
    expect(fetchMock.mock.calls[0][1].body).toBe('{"a":1}');
  });
});
