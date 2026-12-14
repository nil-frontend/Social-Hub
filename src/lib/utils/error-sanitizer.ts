const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|authorization|cookie|api[_-]?key|signature|bearer)/i;

const MAX_KEYS = 24;
const MAX_STRING_LEN = 800;

/**
 * Redacts Bearer headers and inline token/secret key-value pairs from freeform text.
 */
export function redactSecretText(
  text: string | null | undefined,
  maxLen: number = MAX_STRING_LEN
): string | null {
  if (!text) return null;
  const cleaned = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /(access_token|refresh_token|client_secret|api[_-]?key|secret|password)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi,
      "$1=[REDACTED]"
    )
    .trim();
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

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
      clean[safeKey] = redactSecretText(value, MAX_STRING_LEN) ?? "";
      count++;
      continue;
    }

    if (Array.isArray(value)) {
      clean[safeKey] = value
        .slice(0, 10)
        .map((item) =>
          typeof item === "string"
            ? redactSecretText(item, 200) ?? ""
            : typeof item === "number" || typeof item === "boolean" || item === null
            ? item
            : redactSecretText(String(item), 200) ?? ""
        );
      count++;
      continue;
    }

    if (typeof value === "object") {
      const sanitizedNested = !Array.isArray(value)
        ? sanitizeErrorDetails(value as Record<string, unknown>)
        : null;
      clean[safeKey] =
        sanitizedNested !== null
          ? sanitizedNested
          : redactSecretText(JSON.stringify(value), MAX_STRING_LEN) ?? "{}";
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
