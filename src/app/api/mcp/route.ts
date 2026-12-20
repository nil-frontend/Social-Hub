import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import {
  authenticateMcpRequest,
  MCP_SECURITY_HEADERS,
} from "@/lib/mcp/auth";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import { MAX_MCP_BODY_BYTES } from "@/lib/mcp/constants";
import { createSocialHubMcpServer } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(MCP_SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleMcpRequest(request: Request): Promise<Response> {
  const auth = await authenticateMcpRequest(request);
  if (!auth.ok) {
    return auth.response;
  }

  const trustedOrigin = resolveTrustedRequestOrigin(
    request.headers,
    new URL(request.url).origin
  );
  const server = createSocialHubMcpServer(auth.context, trustedOrigin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, {
      authInfo: {
        token: auth.context.tokenPrefix,
        clientId: auth.context.tokenId,
        scopes: auth.context.scopes,
      },
    });
    return withSecurityHeaders(response);
  } catch (err) {
    console.error(
      "[MCP Route] Request handling failed:",
      err instanceof Error ? err.message : "unknown"
    );
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error." },
        id: null,
      },
      { status: 500, headers: MCP_SECURITY_HEADERS }
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function POST(request: Request): Promise<Response> {
  return handleMcpRequest(request);
}

export async function GET(): Promise<Response> {
  return NextResponse.json(
    { error: "Method Not Allowed on stateless MCP endpoint. Use POST." },
    {
      status: 405,
      headers: {
        ...MCP_SECURITY_HEADERS,
        Allow: "POST",
      },
    }
  );
}

export async function DELETE(): Promise<Response> {
  return NextResponse.json(
    { error: "Method Not Allowed on stateless MCP endpoint." },
    {
      status: 405,
      headers: {
        ...MCP_SECURITY_HEADERS,
        Allow: "POST",
      },
    }
  );
}
