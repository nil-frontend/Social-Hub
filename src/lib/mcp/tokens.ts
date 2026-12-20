import crypto from "crypto";
import { MCP_TOKEN_PREFIX } from "@/lib/mcp/constants";

// 32 random bytes encoded as base64url is always exactly 43 chars
const MCP_TOKEN_REGEX = /^sh_mcp_[A-Za-z0-9_-]{43}$/;

/**
 * Generates a cryptographically strong 256-bit MCP Personal Access Token.
 * Format: `sh_mcp_<43 base64url chars>` (50 chars total).
 */
export function generateMcpToken(): string {
  return `${MCP_TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
}

/**
 * Returns the lowercase 64-char SHA-256 hex digest stored in Postgres.
 * Plaintext tokens are never persisted.
 */
export function hashMcpToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Returns a safe short display prefix (e.g. `sh_mcp_Ab12Cd`) for Settings UI & logs.
 */
export function extractTokenPrefix(rawToken: string): string {
  return rawToken.slice(0, 13);
}

/**
 * Validates token syntax strictly before hashing or hitting the database.
 */
export function isValidMcpTokenFormat(rawToken: string): boolean {
  return MCP_TOKEN_REGEX.test(rawToken);
}

/**
 * One-way short IP fingerprint for brute-force / denial audit entries without storing raw IPs.
 */
export function hashClientIpForAudit(ip: string): string {
  return crypto.createHash("sha256").update(ip, "utf8").digest("hex").slice(0, 16);
}
