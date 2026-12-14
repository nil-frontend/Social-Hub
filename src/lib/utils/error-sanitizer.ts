const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|authorization|cookie|api[_-]?key|signature|bearer)/i;

const MAX_KEYS = 24;
const MAX_STRING_LEN = 800;

/**
 * Sanitizes an error-detail record before persisting to JSONB so tokens,
 * cookies, secrets, or oversized payloads are never stored.
 */
export function sanitizeErrorDetails(
  raw: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const clean: Record<string, unknown> = {};
  let count = 0;

  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_KEYS) break;
    const safeKey = String(key).trim().slice(0, 64);
    if (!safeKey || SENSITIVE_KEY_PATTERN.test(safeKey)) continue;

    if (value === undefined) continue;
    if (value === null || typeof value === "boolean" || typeof value === "number") {
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      clean[safeKey] = value;
      count++;
      continue;
    }

    if (typeof value === "string") {
      clean[safeKey] = value
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
        .slice(0, MAX_STRING_LEN);
      count++;
      continue;
    }

    if (Array.isArray(value)) {
      clean[safeKey] = value
        .slice(0, 10)
        .map((item) =>
          typeof item === "string"
            ? item.slice(0, 200)
            : typeof item === "number" || typeof item === "boolean" || item === null
            ? item
            : String(item).slice(0, 200)
        );
      count++;
      continue;
    }

    if (typeof value === "object") {
      clean[safeKey] = JSON.stringify(value).slice(0, MAX_STRING_LEN);
      count++;
    }
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

/**
 * Derives a compact, queryable error code string from platform & error text.
 */
export function inferPlatformErrorCode(
  platform: string,
  errorMessage?: string | null
): string {
  const prefix =
    platform === "instagram" ? "IG" : platform === "facebook" ? "FB" : "YT";
  const msg = (errorMessage || "").toLowerCase();

  if (msg.includes("invalid video keywords") || msg.includes("invalidtags") || msg.includes("500-character")) {
    return `${prefix}_INVALID_TAGS`;
  }
  if (msg.includes("50 mb") || msg.includes("hosted video url")) {
    return `${prefix}_HOSTED_URL_REQUIRED`;
  }
  if (msg.includes("quota") || msg.includes("daily upload limit") || msg.includes("rate limit")) {
    return `${prefix}_RATE_OR_QUOTA`;
  }
  if (msg.includes("expired") || msg.includes("revoked") || msg.includes("reconnect") || msg.includes("unauthorized")) {
    return `${prefix}_AUTH_EXPIRED`;
  }
  if (msg.includes("permission")) {
    return `${prefix}_PERMISSION_DENIED`;
  }
  if (msg.includes("timeout") || msg.includes("network") || msg.includes("unexpected error")) {
    return `${prefix}_TRANSIENT_ERROR`;
  }
  if (msg.includes("schedule")) {
    return `${prefix}_INVALID_SCHEDULE`;
  }

  return `${prefix}_PUBLISH_FAILED`;
}
