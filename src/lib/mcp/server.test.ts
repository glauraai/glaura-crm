import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PROTOCOL_VERSION,
  executeMcpTool,
  handleMcpPayload,
  isMcpAuthorized,
  MCP_TOOLS,
} from "./server";

function mockHeaders(values: Record<string, string>) {
  const map = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => map.get(name.toLowerCase()) ?? null };
}

describe("isMcpAuthorized", () => {
  it("accepts matching Bearer token or x-api-key and rejects invalid/missing secret", () => {
    expect(isMcpAuthorized(mockHeaders({ authorization: "Bearer secret-123" }), "secret-123")).toBe(true);
    expect(isMcpAuthorized(mockHeaders({ "x-api-key": "secret-123" }), "secret-123")).toBe(true);
    expect(isMcpAuthorized(mockHeaders({ authorization: "Bearer wrong" }), "secret-123")).toBe(false);
    expect(isMcpAuthorized(mockHeaders({ authorization: "Bearer secret-123" }), undefined)).toBe(false);
  });
});

describe("MCP JSON-RPC lifecycle", () => {
  it("negotiates protocol version on initialize and returns server capabilities", async () => {
    const res = await handleMcpPayload({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "allo", version: "1.0" } },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "glaura-crm" },
      },
    });

    const fallback = await handleMcpPayload({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2099-01-01" },
    });
    expect((fallback.body as { result: { protocolVersion: string } }).result.protocolVersion).toBe(
      DEFAULT_PROTOCOL_VERSION,
    );
  });

  it("returns 202 with empty body for notifications/initialized", async () => {
    const res = await handleMcpPayload({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(res).toEqual({ status: 202, body: null });
  });

  it("lists all CRM tools with readOnlyHint annotations", async () => {
    const res = await handleMcpPayload({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    expect(res.status).toBe(200);
    const tools = (res.body as { result: { tools: typeof MCP_TOOLS } }).result.tools;
    expect(tools.length).toBeGreaterThanOrEqual(8);
    expect(tools.find((t) => t.name === "lookup_salon_by_phone")?.annotations.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "log_call_note")?.annotations.readOnlyHint).toBe(false);
    expect(tools.find((t) => t.name === "propose_crm_update")?.annotations.readOnlyHint).toBe(false);
  });

  it("rejects unknown tools with JSON-RPC -32602", async () => {
    const res = await handleMcpPayload({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "nonexistent_tool", arguments: {} },
    });
    expect(res.status).toBe(200);
    expect((res.body as { error: { code: number } }).error.code).toBe(-32602);
  });
});

describe("MCP CRM tools execution", () => {
  it("looks up a salon by phone via Contact match and returns full dossier", async () => {
    const fakeDb = {
      contact: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ct_1",
          name: "Sophie Martin",
          role: "Gérante",
          isDecisionMaker: true,
          salonId: "sal_1",
        }),
      },
      salon: {
        findFirst: vi.fn().mockResolvedValue({
          id: "sal_1",
          name: "Maison Lumière",
          address: "12 rue de Rivoli, Paris",
          arrondissement: "75004",
          phone: "0612345678",
          contactName: "Sophie Martin",
          contactEmail: "sophie@maisonlumiere.fr",
          instagram: "maisonlumiere.paris",
          bookingTool: "PLANITY",
          bookingUrl: "https://planity.com/maison-lumiere",
          status: "INTERESSE",
          metier: ["COIFFURE"],
          sourceLabel: "Page /laura",
          acquisitionChannel: "ADS",
          utmSource: "meta",
          utmCampaign: "laura_paris",
          gtmScore: 84,
          gtmPriority: "A",
          gtmAngle: "Messages et appels hors horaires (Laura IA)",
          gtmScoreBreakdown: { revenueEur: 420000, revenueYear: 2025, igFollowers: 18500 },
          prepBriefJson: { salonSummary: "Salon premium Paris 4e" },
          notes: "Intéressée par Laura IA",
          lastContactedAt: null,
          nextActionAt: null,
          assignedTo: { id: "u_1", name: "Tiago Barbeitos", email: "tiago@glaura.ai" },
          contacts: [],
          opportunities: [{ id: "opp_1", title: "Abonnement Glaura", stage: "R1_PROGRAMME", monthlyAmountEur: 79, nextStep: "Démo jeudi", nextStepAt: null, atRisk: false, riskReason: null, qualificationJson: null }],
          activities: [],
          transcripts: [],
          tasks: [],
          objectionRecords: [],
        }),
      },
    } as unknown as Parameters<typeof handleMcpPayload>[1];

    const res = await handleMcpPayload(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "lookup_salon_by_phone", arguments: { phone: "+33 6 12 34 56 78" } },
      },
      fakeDb,
    );

    expect(res.status).toBe(200);
    const content = (res.body as { result: { content: Array<{ text: string }> } }).result.content[0].text;
    const data = JSON.parse(content);
    expect(data.found).toBe(true);
    expect(data.salon.name).toBe("Maison Lumière");
    expect(data.salon.gtm.priority).toBe("A");
    expect(data.salon.gtm.score).toBe(84);
    expect(data.salon.acquisitionChannel).toBe("ADS");
    expect(data.matchedContact.name).toBe("Sophie Martin");
  });

  it("creates a PENDING AgentSuggestion via propose_crm_update without mutating pipeline stage directly", async () => {
    const createSuggestion = vi.fn().mockResolvedValue({ id: "sug_1", status: "PENDING", kind: "STAGE_CHANGE" });
    const fakeDb = {
      salon: {
        findFirst: vi.fn().mockResolvedValue({
          id: "sal_1",
          name: "Maison Lumière",
          assignedToId: "u_1",
          opportunities: [{ id: "opp_1", stage: "CONTACTE" }],
        }),
      },
      agentSuggestion: { create: createSuggestion },
    } as unknown as Parameters<typeof handleMcpPayload>[1];

    const res = await handleMcpPayload(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "propose_crm_update",
          arguments: {
            salonId: "sal_1",
            summary: "Passer en R1 programmé après appel Allo",
            proposedStage: "R1_PROGRAMME",
            nextStep: "Démo mardi 14h",
          },
        },
      },
      fakeDb,
    );

    expect(res.status).toBe(200);
    expect(createSuggestion).toHaveBeenCalledTimes(1);
    const content = JSON.parse(
      (res.body as { result: { content: Array<{ text: string }> } }).result.content[0].text,
    );
    expect(content).toMatchObject({ ok: true, suggestionId: "sug_1", status: "PENDING", kind: "STAGE_CHANGE" });
  });
});

describe("identify_caller", () => {
  function mockDb(opts: {
    contact?: { id: string; name: string; role: string | null; isDecisionMaker: boolean; salonId: string } | null;
    salonRows?: { id: string }[];
    salon?: { name: string; contactName: string | null; assignedTo: { name: string | null; email: string } | null } | null;
  }) {
    return {
      contact: { findFirst: vi.fn().mockResolvedValue(opts.contact ?? null) },
      $queryRaw: vi.fn().mockResolvedValue(opts.salonRows ?? []),
      salon: { findUnique: vi.fn().mockResolvedValue(opts.salon ?? null) },
    } as unknown as Parameters<typeof executeMcpTool>[2];
  }

  const parse = (res: { content: Array<{ text: string }> }) => JSON.parse(res.content[0].text);

  it("is exposed as a read-only tool", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "identify_caller");
    expect(tool?.annotations.readOnlyHint).toBe(true);
  });

  it("returns only salon name and first names for a known contact", async () => {
    const db = mockDb({
      contact: { id: "c1", name: "Sophie Martin", role: "Gérante", isDecisionMaker: true, salonId: "s1" },
      salon: { name: "Emma Beauty", contactName: "Autre Nom", assignedTo: { name: "Marc Dupont", email: "marc@glaura.ai" } },
    });
    const body = parse(await executeMcpTool("identify_caller", { phone: "06 12 34 56 78" }, db));
    expect(body).toEqual({
      found: true,
      salonName: "Emma Beauty",
      contactFirstName: "Sophie",
      assignedRepFirstName: "Marc",
    });
  });

  it("falls back to the salon phone and salon contactName, and never leaks other fields", async () => {
    const db = mockDb({
      salonRows: [{ id: "s2" }],
      salon: { name: "Studio Lila", contactName: "Nadia K.", assignedTo: null },
    });
    const body = parse(await executeMcpTool("identify_caller", { phone: "+33145678901" }, db));
    expect(body).toEqual({ found: true, salonName: "Studio Lila", contactFirstName: "Nadia", assignedRepFirstName: null });
    expect(Object.keys(body).sort()).toEqual(["assignedRepFirstName", "contactFirstName", "found", "salonName"]);
  });

  it("returns found:false for an unknown number without echoing CRM data", async () => {
    const body = parse(await executeMcpTool("identify_caller", { phone: "0699999999" }, mockDb({})));
    expect(body).toEqual({ found: false });
  });

  it("rejects missing phone", async () => {
    const res = await executeMcpTool("identify_caller", {}, mockDb({}));
    expect(res.isError).toBe(true);
  });
});
