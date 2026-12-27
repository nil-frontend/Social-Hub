import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import {
  MCP_QUERY_SECRET_PARAMS,
  MCP_SCOPES,
} from "@/lib/mcp/constants";
import {
  hashClientIpForAudit,
  hashMcpToken,
  isValidMcpTokenFormat,
} from "@/lib/mcp/tokens";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import type { McpScope } from "@/types/database";

export interface McpAuthContext {
  tokenId: string;
  userId: string;
  tokenPrefix: string;
  scopes: McpScope[];
  expiresAt: string;
}

export const MCP_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/**
 * Streams a request body up to `maxBytes` without buffering unbounded payloads into memory.
 */
export async function readBoundedText(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "Request body too large." };
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: "Request body too large." };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, status: 400, error: "Failed to read request body." };
  }

  return { ok: true, text: Buffer.concat(chunks, totalBytes).toString("utf8") };
}

function mcpErrorResponse(
  status: number,
  message: string,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: status === 401 ? -32001 : status === 403 ? -32003 : -32000,
        message,
      },
      id: null,
    },
    {
      status,
      headers: {
        ...MCP_SECURITY_HEADERS,
        ...(extraHeaders || {}),
      },
    }
  );
}

function unauthorizedResponse(
  resourceMetadataUrl: string,
  retryAfterSeconds?: number
): NextResponse {
  const headers: Record<string, string> = {
    "WWW-Authenticate": `Bearer realm="Social-Hub MCP", resource_metadata="${resourceMetadataUrl}"`,
  };
  if (typeof retryAfterSeconds === "number" && retryAfterSeconds > 0) {
    headers["Retry-After"] = String(retryAfterSeconds);
    return mcpErrorResponse(
      429,
      `Too many authentication attempts. Retry in ${retryAfterSeconds}s.`,
      headers
    );
  }
  return mcpErrorResponse(401, "Unauthorized. Valid MCP Bearer token required.", headers);
}

function isOriginAllowed(request: Request): boolean {
  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) {
    // Non-browser CLI / desktop / server-to-server MCP clients omit Origin
    return true;
  }
  if (rawOrigin === "null") {
    return false;
  }
  try {
    const reqUrl = new URL(request.url);
    const trustedOrigin = resolveTrustedRequestOrigin(request.headers, reqUrl.origin);
    return new URL(rawOrigin).origin === trustedOrigin;
  } catch {
    return false;
  }
}

function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const parts = headerValue.trim().split(/\s+/);
  if (parts.length !== 2) return null;
  if (parts[0].toLowerCase() !== "bearer") return null;
  const token = parts[1];
  return token.length > 0 ? token : null;
}

/**
 * Authenticates an incoming Streamable HTTP MCP request fail-closed:
 * 1. Global kill-switch (`MCP_ENABLED=false` -> 503)
 * 2. Strict `Origin` validation (DNS rebinding protection)
 * 3. Rejects query-string tokens so secrets never enter access logs
 * 4. Strict `Authorization: Bearer sh_mcp_...` format check
 * 5. IP-keyed fail-closed brute-force lockout (`MCP_AUTH_FAIL`)
 * 6. Atomic SHA-256 verification RPC (`verify_mcp_api_token`) including live
 *    `is_user_access_allowed(user_id)` approval/date-window gating
 */
export async function authenticateMcpRequest(
  request: Request
): Promise<
  | { ok: true; context: McpAuthContext }
  | { ok: false; response: NextResponse }
> {
  if (process.env.MCP_ENABLED === "false") {
    return {
      ok: false,
      response: mcpErrorResponse(503, "MCP server is temporarily disabled."),
    };
  }

  if (!isOriginAllowed(request)) {
    return {
      ok: false,
      response: mcpErrorResponse(403, "Forbidden origin."),
    };
  }

  const reqUrl = new URL(request.url);
  const trustedOrigin = resolveTrustedRequestOrigin(request.headers, reqUrl.origin);
  const resourceMetadataUrl = `${trustedOrigin}/.well-known/oauth-protected-resource`;

  const lowerQueryKeys = new Set(
    Array.from(reqUrl.searchParams.keys()).map((k) => k.toLowerCase())
  );
  for (const param of MCP_QUERY_SECRET_PARAMS) {
    if (lowerQueryKeys.has(param.toLowerCase())) {
      return {
        ok: false,
        response: mcpErrorResponse(
          401,
          "Passing tokens in URL query parameters is forbidden. Use Authorization: Bearer header.",
          {
            "WWW-Authenticate": `Bearer realm="Social-Hub MCP", resource_metadata="${resourceMetadataUrl}"`,
          }
        ),
      };
    }
  }

  const ip = getClientIpFromHeaders(request.headers);
  const ipHash = hashClientIpForAudit(ip);
  const rawToken = extractBearerToken(request.headers.get("authorization"));

  const recordFailure = async (reason: string) => {
    const rl = await checkRateLimit(RATE_LIMITS.MCP_AUTH_FAIL, `ip:${ipHash}`);
    await writeMcpAuditLog({
      eventType: "auth_denied",
      outcome: "denied",
      details: { reason, ip_hash: ipHash },
    });
    if (!rl.allowed) {
      return unauthorizedResponse(resourceMetadataUrl, rl.retryAfterSeconds);
    }
    return unauthorizedResponse(resourceMetadataUrl);
  };

  if (!rawToken) {
    return { ok: false, response: await recordFailure("missing_bearer") };
  }

  if (!isValidMcpTokenFormat(rawToken)) {
    return { ok: false, response: await recordFailure("invalid_format") };
  }

  try {
    const tokenHash = hashMcpToken(rawToken);
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("verify_mcp_api_token", {
      p_token_hash: tokenHash,
    });

    if (error) {
      console.error("[MCP Auth] Token verification RPC error:", error.message);
      return {
        ok: false,
        response: mcpErrorResponse(503, "MCP authentication service unavailable."),
      };
    }

    if (!Array.isArray(data) || data.length === 0) {
      return { ok: false, response: await recordFailure("invalid_or_inactive") };
    }

    const row = data[0] as {
      token_id: string;
      user_id: string;
      token_prefix: string;
      scopes: string[];
      expires_at: string;
    };

    const allowedSet = new Set<string>(MCP_SCOPES);
    const verifiedScopes = (row.scopes || []).filter((s): s is McpScope =>
      allowedSet.has(s)
    );

    if (verifiedScopes.length === 0) {
      return { ok: false, response: await recordFailure("no_valid_scopes") };
    }

    return {
      ok: true,
      context: {
        tokenId: row.token_id,
        userId: row.user_id,
        tokenPrefix: row.token_prefix,
        scopes: verifiedScopes,
        expiresAt: row.expires_at,
      },
    };
  } catch {
    return {
      ok: false,
      response: mcpErrorResponse(503, "MCP authentication service unavailable."),
    };
  }
}

export function hasMcpScope(ctx: McpAuthContext, required: McpScope): boolean {
  return ctx.scopes.includes(required);
}

/**
 * Checks required scope + fail-closed Postgres rate limit for an MCP tool invocation.
 */
export async function authorizeMcpToolCall(
  ctx: McpAuthContext,
  toolName: string,
  requiredScope: McpScope
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!hasMcpScope(ctx, requiredScope)) {
    await writeMcpAuditLog({
      userId: ctx.userId,
      tokenId: ctx.tokenId,
      eventType: "scope_denied",
      toolName,
      outcome: "denied",
      details: { required_scope: requiredScope },
    });
    return {
      ok: false,
      error: `Forbidden: this token lacks the required '${requiredScope}' scope.`,
    };
  }

  const policy =
    requiredScope === "mcp:delete"
      ? RATE_LIMITS.MCP_DELETE
      : requiredScope === "mcp:publish"
      ? RATE_LIMITS.MCP_PUBLISH
      : requiredScope === "mcp:write"
      ? RATE_LIMITS.MCP_WRITE
      : requiredScope === "mcp:ai"
      ? RATE_LIMITS.MCP_AI
      : RATE_LIMITS.MCP_READ;

  const rl = await checkRateLimit(policy, `user:${ctx.userId}`);
  if (!rl.allowed) {
    return {
      ok: false,
      error: `Rate limit exceeded for '${requiredScope}'. Retry in ${rl.retryAfterSeconds}s.`,
    };
  }

  return { ok: true };
}
