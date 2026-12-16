import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  budget: vi.fn(),
  haiku: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/lib/db", () => ({ prisma: { objectionRecord: { findMany: m.findMany } } }));
vi.mock("@/lib/agents/llm", () => ({ checkUserAiBudget: m.budget, runCachedHaikuText: m.haiku }));

import { POST } from "./route";

function ask(body: unknown) {
  return POST(new Request("http://localhost/api/playbook/ask", { method: "POST", body: JSON.stringify(body) }));
}

describe("POST /api/playbook/ask — produit scope", () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    m.auth.mockResolvedValue({ user: { id: "u1" } });
    m.budget.mockResolvedValue({ allowed: true });
    m.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = originalKey;
  });

  it("rejects anonymous users", async () => {
    m.auth.mockResolvedValue(null);
    expect((await ask({ question: "Shopify dispo ?", scope: "produit" })).status).toBe(401);
  });

  it("answers from the playbook search when no AI key is set", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const res = await ask({ question: "Shopify c'est dispo ?", scope: "produit" });
    const data = await res.json();
    expect(data.source).toBe("playbook_static");
    expect(data.answer).toContain("Connexion Shopify");
    expect(m.haiku).not.toHaveBeenCalled();
  });

  it("uses the product prompt with the AI and falls back to search on error", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    m.haiku.mockResolvedValueOnce({ text: "**Réponse** : oui", usage: {} });
    const ok = await (await ask({ question: "Shopify c'est dispo ?", scope: "produit" })).json();
    expect(ok.source).toBe("mentor_haiku");
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("Playbook produit");
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("25 SMS");

    m.haiku.mockRejectedValueOnce(new Error("down"));
    const fallback = await (await ask({ question: "Shopify c'est dispo ?", scope: "produit" })).json();
    expect(fallback.source).toBe("playbook_static");
  });

  it("refuses when the monthly AI budget is spent", async () => {
    m.budget.mockResolvedValue({ allowed: false, reason: "Plafond atteint" });
    expect((await ask({ question: "Shopify dispo ?", scope: "produit" })).status).toBe(429);
  });
});

describe("POST /api/playbook/ask — commercial scope", () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    m.auth.mockResolvedValue({ user: { id: "u1" } });
    m.budget.mockResolvedValue({ allowed: true });
    m.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = originalKey;
  });

  it("defaults to the commercial scope and answers from the sales playbook without AI", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const data = await (await ask({ question: "Elle me dit qu'elle a déjà Planity" })).json();
    expect(data.source).toBe("playbook_static");
    expect(data.answer).toContain("J'ai déjà Planity");
  });

  it("grounds the AI in the published sales playbook and falls back on error", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    m.haiku.mockResolvedValueOnce({ text: "Réponse", usage: {} });
    await ask({ question: "Que dire si elle veut réfléchir ?", scope: "commercial" });
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("Playbook commercial publié");
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("Je vais réfléchir");
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("100 SMS");
    expect(m.haiku.mock.calls[0][0].systemPrompt).toContain("0,07 € HT");
    expect(m.haiku.mock.calls[0][0].systemPrompt).not.toMatch(/verbatim/i);

    m.haiku.mockRejectedValueOnce(new Error("down"));
    const res = await ask({ question: "Que dire si elle veut réfléchir ?" });
    expect(res.status).toBe(200);
    expect((await res.json()).source).toBe("playbook_static");
  });
});
