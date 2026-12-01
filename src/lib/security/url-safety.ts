import { lookup } from "dns/promises";
import net from "net";

/**
 * Validates that a redirect target is a strict same-origin relative path
 * (prevents open redirects via `//evil.com`, `/\evil.com`, `@evil.com`, or full URLs).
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
    if (parsed.origin !== "https://internal.socialhub.invalid") {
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
 * Resolves the canonical request origin safely without blindly trusting arbitrary
 * `X-Forwarded-Host` / `Host` headers.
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
    if (isExactLoopbackHost(hostnameOnly)) {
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
      return new URL(fallbackUrlOrigin).origin;
    } catch {
      // ignore invalid fallback URL
    }
  }

  return configuredOrigin || "http://localhost:3000";
}

/**
 * Validates that a Supabase Storage object path stays strictly within `${userId}/`
 * with no traversal or unexpected characters.
 */
export function validateSafeStoragePath(storagePath: string, userId: string): boolean {
  if (!storagePath || !userId) return false;
  if (
    storagePath.includes("..") ||
    storagePath.includes("\\") ||
    storagePath.includes("//") ||
    /[\u0000-\u001f\u007f]/.test(storagePath)
  ) {
    return false;
  }
  const expectedPrefix = `${userId}/`;
  if (!storagePath.startsWith(expectedPrefix)) {
    return false;
  }
  const rest = storagePath.slice(expectedPrefix.length);
  return /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(rest);
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * CGNAT, multicast, or unspecified address space.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isBlockedIpAddress(mapped);
    }
    const hexPair = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexPair) {
      const hi = parseInt(hexPair[1], 16);
      const lo = parseInt(hexPair[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isBlockedIpAddress(ipv4);
    }
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba metadata
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
    if (a >= 224) return true; // multicast & reserved 240.0.0.0/4
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 ULA
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Resolves DNS for a hostname and rejects if any returned A/AAAA record is non-public.
 */
export async function assertHostnameResolvesPublicly(hostname: string): Promise<void> {
  const cleanHost = hostname.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (
    !cleanHost ||
    cleanHost === "localhost" ||
    cleanHost.endsWith(".localhost") ||
    cleanHost.endsWith(".local") ||
    cleanHost.endsWith(".internal")
  ) {
    throw new Error("Localhost and internal hostnames cannot be accessed.");
  }

  if (net.isIP(cleanHost)) {
    if (isBlockedIpAddress(cleanHost)) {
      throw new Error("Private or loopback IP addresses are blocked.");
    }
    return;
  }

  let records: { address: string; family: number }[];
  try {
    records = await lookup(cleanHost, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname "${cleanHost}".`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for "${cleanHost}".`);
  }

  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error("Target host resolves to a restricted private or internal network address.");
    }
  }
}
