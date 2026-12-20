import { NextRequest, NextResponse } from "next/server";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import { MCP_SCOPES } from "@/lib/mcp/constants";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const origin = resolveTrustedRequestOrigin(
    request.headers,
    new URL(request.url).origin
  );

  return NextResponse.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/mcp-consent`,
      token_endpoint: `${origin}/api/oauth/mcp/token`,
      registration_endpoint: `${origin}/api/oauth/mcp/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [...MCP_SCOPES],
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
      },
    }
  );
}
