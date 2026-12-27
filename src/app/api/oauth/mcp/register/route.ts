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
  // RFC 7591 makes client_name optional; some clients omit it or send null.
  client_name: z.string().trim().max(100).nullish(),
  redirect_uris: z.array(z.string().trim().min(1).max(1024)).min(1).max(10),
  grant_types: z.array(z.string()).nullish(),
  response_types: z.array(z.string()).nullish(),
  token_endpoint_auth_method: z.string().nullish(),
});

function summarizeRejectedUri(raw: string): string {
  const len = raw.length;
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.hostname} (len=${len}, hash=${raw.includes("#")}, star=${raw.includes("*")})`;
  } catch {
    return `unparseable (len=${len})`;
  }
}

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
    const issueFields = parsed.error.issues.map((i) => i.path.join(".") || "body");
    const rawUris =
      body && typeof body === "object" && Array.isArray((body as Record<string, unknown>).redirect_uris)
        ? ((body as Record<string, unknown>).redirect_uris as unknown[]).length
        : 0;
    console.warn("[MCP OAuth Register] Rejected client metadata:", {
      ipHash,
      fields: issueFields,
      redirectUriCount: rawUris,
      hasClientName: Boolean(
        body && typeof body === "object" && (body as Record<string, unknown>).client_name
      ),
    });
    return NextResponse.json(
      {
        error: "invalid_client_metadata",
        error_description: "1-10 valid redirect_uris required (client_name optional, max 100 chars).",
      },
      { status: 400, headers: MCP_SECURITY_HEADERS }
    );
  }

  const rawClientName = (parsed.data.client_name || "").trim();
  const clientName = rawClientName.length >= 2 ? rawClientName : "MCP Client";

  const validRedirectUris: string[] = [];
  for (const rawUri of parsed.data.redirect_uris) {
    const cleanUri = validateOAuthRedirectUri(rawUri);
    if (!cleanUri) {
      const safeClientName = clientName.replace(/[^\x20-\x7E]/g, "").slice(0, 60);
      console.warn("[MCP OAuth Register] Rejected redirect_uri:", {
        ipHash,
        clientName: safeClientName,
        uri: summarizeRejectedUri(rawUri),
      });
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
    client_name: clientName,
    redirect_uris: validRedirectUris,
    token_endpoint_auth_method: "none",
    expires_at: expiresAtIso,
  });

  if (error) {
    console.warn("[MCP OAuth Register] DB insert failed:", {
      ipHash,
      code: error.code,
      redirectUriCount: validRedirectUris.length,
    });
    return NextResponse.json(
      { error: "server_error", error_description: "Failed to register OAuth client." },
      { status: 500, headers: MCP_SECURITY_HEADERS }
    );
  }

  return NextResponse.json(
    {
      client_id: clientId,
      client_id_issued_at: createdAt,
      client_name: clientName,
      redirect_uris: validRedirectUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: MCP_SECURITY_HEADERS }
  );
}
