import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import {
  MAX_ACTIVE_MCP_TOKENS_PER_USER,
  MAX_MCP_BODY_BYTES,
  MCP_SCOPES,
} from "@/lib/mcp/constants";
import { MCP_SECURITY_HEADERS, readBoundedText } from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import {
  extractTokenPrefix,
  generateMcpToken,
  hashClientIpForAudit,
  hashMcpToken,
} from "@/lib/mcp/tokens";
import {
  hashOAuthCode,
  isValidAuthorizationCodeFormat,
  isValidOAuthClientId,
  validateOAuthRedirectUri,
  verifyPkceS256,
} from "@/lib/mcp/oauth";
import type { McpScope } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function oauthError(
  error: string,
  description: string,
  status = 400,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(
    { error, error_description: description },
    {
      status,
      headers: {
        ...MCP_SECURITY_HEADERS,
        ...(extraHeaders || {}),
      },
    }
  );
}

async function parseTokenRequestParams(
  request: NextRequest
): Promise<{ ok: true; params: Record<string, string> } | { ok: false; status: number; error: string }> {
  const bodyRes = await readBoundedText(request, MAX_MCP_BODY_BYTES);
  if (!bodyRes.ok) {
    return bodyRes;
  }

  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    try {
      const parsed = JSON.parse(bodyRes.text) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed || {})) {
        if (typeof v === "string") out[k] = v;
      }
      return { ok: true, params: out };
    } catch {
      return { ok: false, status: 400, error: "Malformed JSON token request." };
    }
  }

  // Standard RFC 6749 application/x-www-form-urlencoded (reject duplicate keys)
  const params = new URLSearchParams(bodyRes.text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    if (Object.prototype.hasOwnProperty.call(out, k)) {
      return {
        ok: false,
        status: 400,
        error: `Duplicate parameter '${k}' is not allowed in token requests.`,
      };
    }
    out[k] = v;
  }
  return { ok: true, params: out };
}

export async function POST(request: NextRequest) {
  if (process.env.MCP_ENABLED === "false") {
    return oauthError("temporarily_unavailable", "MCP OAuth is disabled.", 503);
  }

  const ipHash = hashClientIpForAudit(getClientIpFromHeaders(request.headers));
  const rl = await checkRateLimit(RATE_LIMITS.MCP_OAUTH_TOKEN, `ip:${ipHash}`);
  if (!rl.allowed) {
    return oauthError(
      "invalid_request",
      `Too many token requests. Retry in ${rl.retryAfterSeconds}s.`,
      429,
      { "Retry-After": String(rl.retryAfterSeconds) }
    );
  }

  const bodyParsed = await parseTokenRequestParams(request);
  if (!bodyParsed.ok) {
    return oauthError("invalid_request", bodyParsed.error, bodyParsed.status);
  }
  const params = bodyParsed.params;

  const grantType = params.grant_type || "";
  const code = params.code || "";
  const redirectUri = params.redirect_uri || "";
  const clientId = params.client_id || "";
  const codeVerifier = params.code_verifier || "";
  const resource = params.resource || "";

  if (grantType !== "authorization_code") {
    console.warn("[MCP OAuth Token] Unsupported grant_type:", {
      ipHash,
      grantType: grantType.replace(/[^a-zA-Z0-9_:-]/g, "").slice(0, 40),
    });
    return oauthError("unsupported_grant_type", "Only authorization_code is supported.");
  }
  if (!isValidAuthorizationCodeFormat(code) || !isValidOAuthClientId(clientId)) {
    console.warn("[MCP OAuth Token] Invalid code/client_id format:", {
      ipHash,
      hasCode: Boolean(code),
      hasClientId: Boolean(clientId),
    });
    return oauthError("invalid_grant", "Invalid authorization code or client_id.");
  }
  if (!redirectUri || !codeVerifier) {
    console.warn("[MCP OAuth Token] Missing redirect_uri or code_verifier:", {
      ipHash,
      hasRedirectUri: Boolean(redirectUri),
      hasCodeVerifier: Boolean(codeVerifier),
    });
    return oauthError("invalid_request", "redirect_uri and code_verifier are required.");
  }

  const admin = createAdminClient();
  const codeHash = hashOAuthCode(code);

  // Look up active authorization code first so transient 503/quota checks do not burn it prematurely
  const { data: codeRow, error: lookupErr } = await admin
    .from("mcp_oauth_codes")
    .select(
      "id, user_id, client_id, redirect_uri, scopes, code_challenge, resource, token_expiry_days"
    )
    .eq("code_hash", codeHash)
    .eq("client_id", clientId)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (lookupErr) {
    return oauthError("server_error", "Could not validate authorization code.", 503);
  }
  if (!codeRow) {
    await writeMcpAuditLog({
      eventType: "auth_denied",
      outcome: "denied",
      details: { reason: "oauth_invalid_or_expired_code", ip_hash: ipHash },
    });
    return oauthError("invalid_grant", "Authorization code is invalid, expired, or already used.");
  }

  const burnCode = async () => {
    await admin
      .from("mcp_oauth_codes")
      .update({ used_at: new Date().toISOString() })
      .eq("id", codeRow.id)
      .is("used_at", null);
  };

  const normalizedRedirectUri = validateOAuthRedirectUri(redirectUri);
  if (!normalizedRedirectUri || codeRow.redirect_uri !== normalizedRedirectUri) {
    await burnCode();
    return oauthError("invalid_grant", "redirect_uri mismatch.");
  }
  const normResource = (r: string) => r.trim().replace(/\/+$/, "");
  if (resource && codeRow.resource && normResource(resource) !== normResource(codeRow.resource)) {
    await burnCode();
    return oauthError("invalid_target", "resource parameter mismatch.");
  }
  if (!verifyPkceS256(codeVerifier, codeRow.code_challenge)) {
    await burnCode();
    await writeMcpAuditLog({
      userId: codeRow.user_id,
      eventType: "auth_denied",
      outcome: "denied",
      details: { reason: "oauth_pkce_failed", ip_hash: ipHash },
    });
    return oauthError("invalid_grant", "PKCE code_verifier verification failed.");
  }

  // Re-verify live workspace access approval / date-window gate
  const { data: allowed, error: allowedErr } = await admin.rpc(
    "is_user_access_allowed",
    { p_user_id: codeRow.user_id }
  );
  if (allowedErr) {
    return oauthError("server_error", "Could not verify workspace access.", 503);
  }
  if (allowed !== true) {
    return oauthError("access_denied", "Account is not currently approved for API access.", 403);
  }

  // Verify active token cap (fail closed on DB errors without burning the code)
  const { count: activeCount, error: countErr } = await admin
    .from("mcp_api_tokens")
    .select("id", { count: "exact", head: true })
    .eq("user_id", codeRow.user_id)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString());

  if (countErr) {
    return oauthError("server_error", "Could not verify active MCP connection quota.", 503);
  }
  if ((activeCount ?? 0) >= MAX_ACTIVE_MCP_TOKENS_PER_USER) {
    return oauthError(
      "invalid_request",
      `Maximum active MCP connections (${MAX_ACTIVE_MCP_TOKENS_PER_USER}) reached. Revoke an unused token in Settings.`,
      400
    );
  }

  const { data: clientRow, error: clientErr } = await admin
    .from("mcp_oauth_clients")
    .select("client_name, expires_at")
    .eq("client_id", clientId)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (clientErr) {
    return oauthError("server_error", "Could not verify OAuth client registration.", 503);
  }
  if (!clientRow) {
    return oauthError("invalid_client", "OAuth client is unknown or expired.", 401);
  }

  const allowedSet = new Set<string>(MCP_SCOPES);
  const scopes = ((codeRow.scopes as string[]) || []).filter((s): s is McpScope =>
    allowedSet.has(s)
  );
  if (scopes.length === 0) {
    return oauthError("invalid_scope", "No valid scopes associated with authorization code.");
  }

  // Atomically consume single-use code right before issuing the access token
  const { data: consumedCode, error: consumeErr } = await admin
    .from("mcp_oauth_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", codeRow.id)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();

  if (consumeErr || !consumedCode) {
    await writeMcpAuditLog({
      userId: codeRow.user_id,
      eventType: "auth_denied",
      outcome: "denied",
      details: { reason: "oauth_code_replay_or_expired", ip_hash: ipHash },
    });
    return oauthError("invalid_grant", "Authorization code is invalid, expired, or already used.");
  }

  const expiryDays = [7, 30, 90].includes(Number(codeRow.token_expiry_days))
    ? Number(codeRow.token_expiry_days)
    : 30;
  const expiresInSeconds = expiryDays * 24 * 60 * 60;
  const expiresAtIso = new Date(Date.now() + expiresInSeconds * 1000).toISOString();

  const rawToken = generateMcpToken();
  const tokenHash = hashMcpToken(rawToken);
  const tokenPrefix = extractTokenPrefix(rawToken);
  const tokenName = `OAuth: ${(clientRow?.client_name || "MCP Client").slice(0, 50)}`;

  const { data: insertedToken, error: insertErr } = await admin
    .from("mcp_api_tokens")
    .insert({
      user_id: codeRow.user_id,
      name: tokenName,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
      scopes,
      expires_at: expiresAtIso,
    })
    .select("id")
    .single();

  if (insertErr || !insertedToken) {
    return oauthError("server_error", "Failed to issue MCP access token.", 500);
  }

  await writeMcpAuditLog({
    userId: codeRow.user_id,
    tokenId: insertedToken.id,
    eventType: "token_created",
    toolName: "oauth_token_exchange",
    outcome: "ok",
    details: { client_id: clientId, scopes, expiry_days: expiryDays },
  });

  return NextResponse.json(
    {
      access_token: rawToken,
      token_type: "Bearer",
      expires_in: expiresInSeconds,
      scope: scopes.join(" "),
    },
    { status: 200, headers: MCP_SECURITY_HEADERS }
  );
}
