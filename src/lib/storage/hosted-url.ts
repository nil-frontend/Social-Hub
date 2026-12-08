export const SUPABASE_FREE_FILE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB

export type HostedVideoProvider = "google-drive" | "dropbox" | "direct";

export interface NormalizedHostedUrl {
  normalizedUrl: string;
  provider: HostedVideoProvider;
}

/**
 * Validates that a URL is strictly http:// or https:// (prevents `javascript:` / `data:` XSS in href sinks).
 */
export function sanitizeSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates that an external media/avatar URL uses HTTPS, carries no embedded credentials,
 * and does not point to a local/private host literal.
 */
export function sanitizeSafeHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
    if (!host || isPrivateOrLocalHostname(host)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Safely decodes URL query message strings without throwing URIError on stray `%` chars.
 */
export function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // Reject single-integer or hex/octal IP representations (e.g. 2130706433, 0x7f000001)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  // Block RFC1918, CGNAT, loopback, link-local & multicast IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && (b === 168 || b === 0)) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
  }

  // Block private / link-local / mapped / transition IPv6 literals
  if (host.includes(":")) {
    if (
      host.startsWith("::") ||
      host.startsWith("0:") ||
      host.startsWith("64:ff9b:") ||
      host.startsWith("100::") ||
      host.startsWith("2001:0:") ||
      host.startsWith("2001:db8:") ||
      host.startsWith("2002:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe8") ||
      host.startsWith("fe9") ||
      host.startsWith("fea") ||
      host.startsWith("feb") ||
      host.startsWith("fec") ||
      host.startsWith("fed") ||
      host.startsWith("fee") ||
      host.startsWith("fef") ||
      host.startsWith("ff")
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts Google Drive file ID from common /file/d/<id>/view, ?id=<id>, or usercontent links
 * and rewrites to a direct streamable download URL, or normalizes Dropbox links to ?raw=1.
 */
export function normalizeHostedVideoUrl(rawInput: string): NormalizedHostedUrl {
  const trimmed = rawInput.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid HTTPS URL (e.g. https://drive.google.com/file/d/...).");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Hosted Video URL must start with https:// so Instagram servers can fetch it.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not permitted.");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new Error("Custom ports are not permitted in Hosted Video URLs.");
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error("Localhost and private network URLs cannot be reached by Instagram.");
  }

  const host = parsed.hostname.toLowerCase();

  if (host === "drive.google.com" || host === "docs.google.com" || host === "drive.usercontent.google.com") {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get("id");
    const fileId = fileMatch?.[1] || idParam;

    if (!fileId) {
      throw new Error(
        "Could not find a Google Drive file ID in this link. Copy the file's share link (/file/d/<ID>/view)."
      );
    }

    return {
      normalizedUrl: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
        fileId
      )}&export=download&confirm=t`,
      provider: "google-drive",
    };
  }

  if (host === "www.dropbox.com" || host === "dropbox.com") {
    parsed.searchParams.delete("dl");
    parsed.searchParams.set("raw", "1");
    return {
      normalizedUrl: parsed.toString(),
      provider: "dropbox",
    };
  }

  return {
    normalizedUrl: parsed.toString(),
    provider: "direct",
  };
}
