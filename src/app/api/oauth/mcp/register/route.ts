import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { MAX_MCP_BODY_BYTES } from "@/lib/mcp/constants";
import { MCP_SECURITY_HEADERS, readBoundedText } from "@/lib/mcp/auth";
import {
  generateOAuthClientId,
  validateOAuthRedirectUri,
} from "@/lib/mcp/oauth";
import { hashClientIpForAudit } from "@/lib/mcp/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const registerSchema = z.object({
  client_name: z.string().trim().min(2).max(100),
  redirect_uris: z.array(z.string().trim().min(1).max(512)).min(1).max(5),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
});

export async function POST(request: NextRequest) {
  if (process.env.MCP_ENABLED === "false") {
    return NextResponse.json(
      { error: "temporarily_unavailable", error_description: "MCP OAuth is disabled." },
      { status: 503, headers: MCP_SECURITY_HEADERS }
    );
  }

  const ipHash = hashClientIpForAudit(getClientIpFromHeaders(request.headers));
  const rl = await checkRateLimit(RATE_LIMITS.MCP_OAUTH_REGISTER, `ip:${ipHash}`);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "invalid_request",
        error_description: `Too many registrations. Retry in ${rl.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: {
          ...MCP_SECURITY_HEADERS,
          "Retry-After": String(rl.retryAfterSeconds),
        },
      }
    );
  }

  const bodyRes = await readBoundedText(request, MAX_MCP_BODY_BYTES);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: bodyRes.error },
      { status: bodyRes.status, headers: MCP_SECURITY_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyRes.text);
  } catch {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "Invalid JSON body." },
      { status: 400, headers: MCP_SECURITY_HEADERS }
    );
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_client_metadata",
        error_description: "client_name (2-100 chars) and 1-5 redirect_uris required.",
      },
      { status: 400, headers: MCP_SECURITY_HEADERS }
    );
  }

  const validRedirectUris: string[] = [];
  for (const rawUri of parsed.data.redirect_uris) {
    const cleanUri = validateOAuthRedirectUri(rawUri);
    if (!cleanUri) {
      return NextResponse.json(
        {
          error: "invalid_redirect_uri",
          error_description:
            "Redirect URIs must use https:// (or exact loopback http://localhost / 127.0.0.1) with no wildcards or fragments.",
        },
        { status: 400, headers: MCP_SECURITY_HEADERS }
      );
    }
    if (!validRedirectUris.includes(cleanUri)) {
      validRedirectUris.push(cleanUri);
    }
  }

  const clientId = generateOAuthClientId();
  const createdAt = Math.floor(Date.now() / 1000);
  const expiresAtIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

  const admin = createAdminClient();
  const { error } = await admin.from("mcp_oauth_clients").insert({
    client_id: clientId,
    client_name: parsed.data.client_name,
    redirect_uris: validRedirectUris,
    token_endpoint_auth_method: "none",
    expires_at: expiresAtIso,
  });

  if (error) {
    return NextResponse.json(
      { error: "server_error", error_description: "Failed to register OAuth client." },
      { status: 500, headers: MCP_SECURITY_HEADERS }
    );
  }

  return NextResponse.json(
    {
      client_id: clientId,
      client_id_issued_at: createdAt,
      client_name: parsed.data.client_name,
      redirect_uris: validRedirectUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: MCP_SECURITY_HEADERS }
  );
}
