import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const gatewayFetch = vi.fn();
const token = vi.fn();
vi.mock("../gateway", () => ({ adminGatewayFetch: (...a: unknown[]) => gatewayFetch(...a), resolveBillingAdminToken: () => token() }));

import { activateProvider, deleteProvider, functionsBaseUrl, setUserPassword } from "./gateway-calls";

beforeEach(() => { gatewayFetch.mockReset(); token.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("gateway calls", () => {
  it("posts to the stripeBilling route", async () => {
    gatewayFetch.mockResolvedValue({ ok: true, data: { success: true, activated: false } });
    const r = await activateProvider({ providerId: "u", enable: true });
    expect(r.ok).toBe(true);
    expect(gatewayFetch).toHaveBeenCalledWith("/stripeBilling/admin-activate-provider", expect.objectContaining({ method: "POST", body: { providerId: "u", enable: true } }));
  });
  it("turns success:false into an error", async () => {
    gatewayFetch.mockResolvedValue({ ok: true, data: { success: false, message: "nope" } });
    expect(await setUserPassword({ providerId: "u", newPassword: "12345678" })).toEqual({ ok: false, error: "nope" });
  });
  it("forwards gateway errors", async () => {
    gatewayFetch.mockResolvedValue({ ok: false, error: "boom" });
    expect(await setUserPassword({ providerId: "u", newPassword: "12345678" })).toEqual({ ok: false, error: "boom" });
  });
});

describe("deleteProvider", () => {
  it("calls the Cloud Function (not the gateway) with the admin token", async () => {
    token.mockResolvedValue("tok");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await deleteProvider({ providerId: "u" })).ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://us-central1-beauty-984c8.cloudfunctions.net/adminDeleteServiceProvider");
    expect(init.headers.authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body)).toEqual({ providerId: "u" });
  });
  it("honours the base URL override", () => {
    vi.stubEnv("GLAURA_CLOUD_FUNCTIONS_BASE_URL", "https://example.test/fn/");
    expect(functionsBaseUrl()).toBe("https://example.test/fn");
  });
  it("reports server refusals and a missing token", async () => {
    token.mockResolvedValue(null);
    expect((await deleteProvider({ providerId: "u" })).ok).toBe(false);
    token.mockResolvedValue("tok");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, message: "Service provider not found." }), { status: 404 })));
    expect(await deleteProvider({ providerId: "u" })).toEqual({ ok: false, error: "Service provider not found." });
  });
});
