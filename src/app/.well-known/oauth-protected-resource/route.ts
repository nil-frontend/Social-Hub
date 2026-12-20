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
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: [...MCP_SCOPES],
      bearer_methods_supported: ["header"],
      resource_documentation: `${origin}/privacy`,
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
