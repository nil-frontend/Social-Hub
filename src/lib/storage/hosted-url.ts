export const SUPABASE_FREE_FILE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB

export type HostedVideoProvider = "google-drive" | "dropbox" | "direct";

export interface NormalizedHostedUrl {
  normalizedUrl: string;
  provider: HostedVideoProvider;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // Block RFC1918 & loopback IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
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

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error("Localhost and private network URLs cannot be reached by Instagram.");
  }

  const host = parsed.hostname.toLowerCase();

  // Google Drive URL normalization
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

  // Dropbox URL normalization (?raw=1 bypasses HTML viewer)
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
