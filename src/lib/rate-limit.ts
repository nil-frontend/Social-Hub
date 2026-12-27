import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface RateLimitPolicy {
  scope: string;
  maxRequests: number;
  windowSeconds: number;
  failClosed?: boolean;
}

export const RATE_LIMITS = {
  AUTH_SIGN_IN: { scope: "auth:signin", maxRequests: 10, windowSeconds: 60, failClosed: true },
  AUTH_SIGN_IN_EMAIL: {
    scope: "auth:signin_email",
    maxRequests: 15,
    windowSeconds: 300,
    failClosed: true,
  },
  AUTH_SIGN_UP: { scope: "auth:signup", maxRequests: 5, windowSeconds: 300, failClosed: true },
  AUTH_RESET_EMAIL: { scope: "auth:reset", maxRequests: 3, windowSeconds: 900, failClosed: true },
  PASSWORD_UPDATE: { scope: "auth:password", maxRequests: 5, windowSeconds: 300, failClosed: true },
  OAUTH_CONNECT: { scope: "oauth:connect", maxRequests: 15, windowSeconds: 300 },
  OAUTH_CALLBACK: { scope: "oauth:callback", maxRequests: 20, windowSeconds: 300 },
  AI_GENERATE: { scope: "ai:generate", maxRequests: 20, windowSeconds: 60, failClosed: true },
  AI_SHARED_DAILY: {
    scope: "ai:shared_daily",
    maxRequests: 60,
    windowSeconds: 86400,
    failClosed: true,
  },
  AI_KEY_VERIFY: { scope: "ai:key_verify", maxRequests: 5, windowSeconds: 300, failClosed: true },
  URL_VALIDATE: { scope: "storage:validate_url", maxRequests: 20, windowSeconds: 60 },
  STORAGE_SIGN: { scope: "storage:sign", maxRequests: 25, windowSeconds: 300, failClosed: true },
  UPLOAD_INIT: { scope: "upload:init", maxRequests: 25, windowSeconds: 300 },
  UPLOAD_PROXY: { scope: "upload:proxy", maxRequests: 120, windowSeconds: 60 },
  DRAFT_MUTATION: { scope: "drafts:mutate", maxRequests: 40, windowSeconds: 60 },
  TESTER_REQUEST_SUBMIT: {
    scope: "tester:submit",
    maxRequests: 10,
    windowSeconds: 600,
    failClosed: true,
  },
  ANALYTICS_READ: { scope: "analytics:read", maxRequests: 20, windowSeconds: 60 },
  YOUTUBE_PLAYLISTS_READ: { scope: "yt:playlists", maxRequests: 60, windowSeconds: 60 },
  AVATAR_REFRESH: { scope: "channels:avatar_refresh", maxRequests: 30, windowSeconds: 60 },
  ERROR_REPORT_SUBMIT: { scope: "feedback:submit", maxRequests: 10, windowSeconds: 600, failClosed: true },
  ACCOUNT_DELETE: { scope: "account:delete", maxRequests: 3, windowSeconds: 300, failClosed: true },
  MCP_AUTH_FAIL: { scope: "mcp:auth_fail", maxRequests: 15, windowSeconds: 300, failClosed: true },
  MCP_TOKEN_MUTATION: { scope: "mcp:token_mutate", maxRequests: 10, windowSeconds: 300, failClosed: true },
  MCP_READ: { scope: "mcp:read", maxRequests: 60, windowSeconds: 60, failClosed: true },
  MCP_AI: { scope: "mcp:ai", maxRequests: 10, windowSeconds: 60, failClosed: true },
  MCP_WRITE: { scope: "mcp:write", maxRequests: 20, windowSeconds: 60, failClosed: true },
  MCP_PUBLISH: { scope: "mcp:publish", maxRequests: 10, windowSeconds: 60, failClosed: true },
  MCP_DELETE: { scope: "mcp:delete", maxRequests: 5, windowSeconds: 300, failClosed: true },
  MCP_OAUTH_REGISTER: {
    scope: "mcp:oauth_register",
    maxRequests: 10,
    windowSeconds: 3600,
    failClosed: true,
  },
  MCP_OAUTH_TOKEN: {
    scope: "mcp:oauth_token",
    maxRequests: 20,
    windowSeconds: 300,
    failClosed: true,
  },
} as const satisfies Record<string, RateLimitPolicy>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: string;
  retryAfterSeconds: number;
}

/**
 * Extracts client IP preferring platform-verified proxy headers (`cf-connecting-ip`,
 * `x-vercel-forwarded-for`, `x-real-ip`), falling back to the rightmost proxy-appended
 * address in `x-forwarded-for`.
 */
export function getClientIpFromHeaders(headerSource: {
  get(name: string): string | null;
}): string {
  const platformIp =
    headerSource.get("x-vercel-forwarded-for")?.split(",").pop()?.trim() ||
    headerSource.get("cf-connecting-ip")?.trim() ||
    headerSource.get("x-real-ip")?.trim();

  if (platformIp) return platformIp.slice(0, 64);

  const forwarded = headerSource.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) return rightmost.slice(0, 64);
  }

  return "unknown";
}

function fallbackDecision(policy: RateLimitPolicy): RateLimitResult {
  if (policy.failClosed) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: new Date(Date.now() + 30_000).toISOString(),
      retryAfterSeconds: 30,
    };
  }
  return {
    allowed: true,
    remaining: 1,
    resetAt: new Date(Date.now() + policy.windowSeconds * 1000).toISOString(),
    retryAfterSeconds: 0,
  };
}

/**
 * Checks and increments an atomic Postgres rate-limit bucket for `(scope, identifier)`.
 */
export async function checkRateLimit(
  policy: RateLimitPolicy,
  identifier: string
): Promise<RateLimitResult> {
  const safeId = (identifier || "unknown").trim().slice(0, 128);
  const bucketKey = `${policy.scope}:${safeId}`;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("check_rate_limit", {
      p_bucket_key: bucketKey,
      p_max_requests: policy.maxRequests,
      p_window_seconds: policy.windowSeconds,
    });

    if (error) {
      console.warn(`[RateLimit] RPC check failed for ${bucketKey}:`, error.message);
      return fallbackDecision(policy);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return fallbackDecision(policy);
    }

    const resetMs = new Date(row.reset_at).getTime();
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));

    return {
      allowed: Boolean(row.allowed),
      remaining: Number(row.remaining ?? 0),
      resetAt: String(row.reset_at),
      retryAfterSeconds,
    };
  } catch (err: any) {
    console.warn(`[RateLimit] Exception for ${bucketKey}:`, err?.message);
    return fallbackDecision(policy);
  }
}

export function rateLimitExceededResponse(result: RateLimitResult) {
  return NextResponse.json(
    {
      error: `Rate limit exceeded. Please retry in ${result.retryAfterSeconds}s.`,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": result.resetAt,
      },
    }
  );
}
