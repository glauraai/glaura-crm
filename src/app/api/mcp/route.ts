/**
 * Remote MCP (Model Context Protocol — Streamable HTTP) endpoint for Glaura CRM.
 *
 * Connect from Allo (`web.withallo.com` -> Intégrations -> MCP -> Ajouter un MCP personnalisé):
 *   - URL du serveur : https://crm.glaura.ai/api/mcp
 *   - Authentification : Jeton d'accès -> Clé API = CRM_MCP_SECRET (sent as Bearer token)
 */

import { NextResponse, type NextRequest } from "next/server";
import { handleMcpPayload, isMcpAuthorized } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, x-api-key, Mcp-Session-Id, MCP-Protocol-Version",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  // Stateless Streamable HTTP server: no server-initiated SSE stream.
  return NextResponse.json(
    { error: "Method Not Allowed: use POST with JSON-RPC 2.0" },
    { status: 405, headers: { ...CORS_HEADERS, Allow: "POST, DELETE, OPTIONS" } },
  );
}

export async function DELETE() {
  return new NextResponse(null, { status: 200, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const secret = process.env.CRM_MCP_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "CRM_MCP_SECRET is not configured" } },
      { status: 503, headers: CORS_HEADERS },
    );
  }

  if (!isMcpAuthorized(req.headers, secret)) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } },
      { status: 401, headers: { ...CORS_HEADERS, "WWW-Authenticate": 'Bearer realm="glaura-crm-mcp"' } },
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const { status, body } = await handleMcpPayload(payload);
  if (body === null) {
    return new NextResponse(null, { status, headers: CORS_HEADERS });
  }
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}
