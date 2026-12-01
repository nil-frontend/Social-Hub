import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface RateLimitPolicy {
  scope: string;
  maxRequests: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  AUTH_SIGN_IN: { scope: "auth:signin", maxRequests: 10, windowSeconds: 60 },
  AUTH_SIGN_UP: { scope: "auth:signup", maxRequests: 5, windowSeconds: 300 },
  AUTH_RESET_EMAIL: { scope: "auth:reset", maxRequests: 3, windowSeconds: 900 },
  PASSWORD_UPDATE: { scope: "auth:password", maxRequests: 5, windowSeconds: 300 },
  OAUTH_CONNECT: { scope: "oauth:connect", maxRequests: 15, windowSeconds: 300 },
  OAUTH_CALLBACK: { scope: "oauth:callback", maxRequests: 20, windowSeconds: 300 },
  AI_GENERATE: { scope: "ai:generate", maxRequests: 20, windowSeconds: 60 },
  AI_KEY_VERIFY: { scope: "ai:key_verify", maxRequests: 5, windowSeconds: 300 },
  URL_VALIDATE: { scope: "storage:validate_url", maxRequests: 20, windowSeconds: 60 },
  STORAGE_SIGN: { scope: "storage:sign", maxRequests: 25, windowSeconds: 300 },
  UPLOAD_INIT: { scope: "upload:init", maxRequests: 25, windowSeconds: 300 },
  UPLOAD_PROXY: { scope: "upload:proxy", maxRequests: 120, windowSeconds: 60 },
  DRAFT_MUTATION: { scope: "drafts:mutate", maxRequests: 40, windowSeconds: 60 },
  ANALYTICS_READ: { scope: "analytics:read", maxRequests: 20, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitPolicy>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: string;
  retryAfterSeconds: number;
}

export function getClientIpFromHeaders(headerSource: {
  get(name: string): string | null;
}): string {
  const realIp = headerSource.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = headerSource.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  return "unknown";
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
      return {
        allowed: true,
        remaining: 1,
        resetAt: new Date(Date.now() + policy.windowSeconds * 1000).toISOString(),
        retryAfterSeconds: 0,
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return {
        allowed: true,
        remaining: policy.maxRequests,
        resetAt: new Date(Date.now() + policy.windowSeconds * 1000).toISOString(),
        retryAfterSeconds: 0,
      };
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
    return {
      allowed: true,
      remaining: 1,
      resetAt: new Date(Date.now() + policy.windowSeconds * 1000).toISOString(),
      retryAfterSeconds: 0,
    };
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
