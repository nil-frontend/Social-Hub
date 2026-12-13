/**
 * Edge- and Node-compatible URL origin and internal path safety helpers.
 */

export function sanitizeInternalRedirectPath(
  rawPath: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!rawPath) return fallback;
  const trimmed = rawPath.trim();

  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, "https://internal.socialhub.invalid");
    if (
      parsed.origin !== "https://internal.socialhub.invalid" ||
      parsed.pathname.startsWith("//")
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

function isExactLoopbackHost(hostWithoutPort: string): boolean {
  const lower = hostWithoutPort.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]";
}

/**
 * Resolves the canonical request origin safely without trusting arbitrary
 * `X-Forwarded-Host` / `Host` headers in production.
 */
export function resolveTrustedRequestOrigin(
  headerSource: { get(name: string): string | null },
  fallbackUrlOrigin?: string
): string {
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  let configuredOrigin: string | null = null;
  let configuredHostname: string | null = null;

  if (configuredAppUrl) {
    try {
      const u = new URL(configuredAppUrl);
      configuredOrigin = u.origin;
      configuredHostname = u.hostname.toLowerCase();
    } catch {
      configuredOrigin = null;
    }
  }

  // In production with a configured non-loopback origin, ignore proxy host headers completely.
  if (
    process.env.NODE_ENV === "production" &&
    configuredOrigin &&
    configuredHostname &&
    !isExactLoopbackHost(configuredHostname)
  ) {
    return configuredOrigin;
  }

  const rawHost = (
    headerSource.get("x-forwarded-host") ||
    headerSource.get("host") ||
    ""
  )
    .split(",")[0]
    .trim();

  const hostSyntaxValid = /^[a-zA-Z0-9.\[\]-]+(:\d{1,5})?$/.test(rawHost);

  if (hostSyntaxValid && rawHost) {
    const hostnameOnly = rawHost.replace(/:\d+$/, "").toLowerCase();
    if (
      process.env.NODE_ENV !== "production" &&
      isExactLoopbackHost(hostnameOnly) &&
      (!configuredHostname || isExactLoopbackHost(configuredHostname))
    ) {
      return `http://${rawHost}`;
    }
    if (configuredHostname && hostnameOnly === configuredHostname && configuredOrigin) {
      return configuredOrigin;
    }
  }

  if (configuredOrigin && (!configuredHostname || !isExactLoopbackHost(configuredHostname))) {
    return configuredOrigin;
  }

  if (fallbackUrlOrigin) {
    try {
      const parsedFallback = new URL(fallbackUrlOrigin);
      if (
        process.env.NODE_ENV !== "production" ||
        !isExactLoopbackHost(parsedFallback.hostname)
      ) {
        return parsedFallback.origin;
      }
    } catch {
      // ignore invalid fallback URL
    }
  }

  return configuredOrigin || "http://localhost:3000";
}
