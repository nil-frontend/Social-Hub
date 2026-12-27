import crypto from "crypto";
import { MCP_SCOPES } from "@/lib/mcp/constants";
import type { McpScope } from "@/types/database";

const OAUTH_CLIENT_ID_REGEX = /^sh_client_[A-Za-z0-9_-]{24,64}$/;
const OAUTH_CODE_REGEX = /^sh_code_[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER_REGEX = /^[A-Za-z0-9\-._~]{43,128}$/;
const PKCE_CHALLENGE_REGEX = /^[A-Za-z0-9_-]{43,128}$/;

export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]";
}

/**
 * Validates an OAuth 2.1 redirect URI strictly:
 * - No wildcards, no fragments, no embedded credentials
 * - `https:` required for all non-loopback hosts
 * - `http:` allowed ONLY for exact loopback (`localhost`, `127.0.0.1`, `[::1]`)
 */
export function validateOAuthRedirectUri(rawUri: string): string | null {
  if (typeof rawUri !== "string") return null;
  const trimmed = rawUri.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  if (trimmed.includes("*") || trimmed.includes("#") || /\s/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) return null;
  const canonical = parsed.toString();
  if (canonical.length > 1024) return null;
  if (parsed.protocol === "https:") return canonical;
  if (parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname)) {
    return canonical;
  }
  return null;
}

export function generateOAuthClientId(): string {
  return `sh_client_${crypto.randomBytes(24).toString("base64url")}`;
}

export function isValidOAuthClientId(clientId: string): boolean {
  return OAUTH_CLIENT_ID_REGEX.test(clientId);
}

export function generateAuthorizationCode(): string {
  return `sh_code_${crypto.randomBytes(32).toString("base64url")}`;
}

export function isValidAuthorizationCodeFormat(code: string): boolean {
  return OAUTH_CODE_REGEX.test(code);
}

export function hashOAuthCode(rawCode: string): string {
  return crypto.createHash("sha256").update(rawCode, "utf8").digest("hex");
}

export function isValidPkceChallenge(challenge: string): boolean {
  return PKCE_CHALLENGE_REGEX.test(challenge);
}

/**
 * Constant-time PKCE S256 verifier validation per RFC 7636.
 */
export function verifyPkceS256(
  codeVerifier: string,
  storedChallenge: string
): boolean {
  if (
    typeof codeVerifier !== "string" ||
    typeof storedChallenge !== "string" ||
    !PKCE_VERIFIER_REGEX.test(codeVerifier) ||
    !PKCE_CHALLENGE_REGEX.test(storedChallenge)
  ) {
    return false;
  }

  const computed = crypto
    .createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");

  const a = Buffer.from(computed, "ascii");
  const b = Buffer.from(storedChallenge, "ascii");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Filters space-delimited OAuth `scope` string to valid Social-Hub MCP scopes.
 */
export function parseRequestedMcpScopes(rawScope?: string | null): McpScope[] {
  const allowed = new Set<string>(MCP_SCOPES);
  if (!rawScope || !rawScope.trim()) {
    return ["mcp:read"];
  }
  const unique = Array.from(
    new Set(
      rawScope
        .trim()
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s): s is McpScope => allowed.has(s))
    )
  );
  return unique.length > 0 ? unique : ["mcp:read"];
}
