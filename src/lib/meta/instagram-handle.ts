/**
 * Strict, zero-SSRF parser for Instagram @username or profile URL submissions.
 * Never performs server-side HTTP fetches; reconstructs canonical URLs strictly
 * from validated handles.
 */

const ALLOWED_INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
]);

const RESERVED_IG_SEGMENTS = new Set([
  "p",
  "reel",
  "reels",
  "stories",
  "explore",
  "accounts",
  "directory",
  "about",
  "developer",
  "developers",
  "legal",
  "api",
  "tv",
  "live",
  "share",
]);

const HANDLE_REGEX = /^[a-z0-9._]{1,30}$/;

export type ParsedInstagramHandle =
  | {
      ok: true;
      username: string;
      profileUrl: string;
    }
  | {
      ok: false;
      error: string;
    };

export function buildSafeInstagramProfileUrl(username: string): string {
  const clean = username.trim().toLowerCase().replace(/^@+/, "");
  if (!HANDLE_REGEX.test(clean)) {
    return "https://www.instagram.com/";
  }
  return `https://www.instagram.com/${clean}/`;
}

export function parseInstagramHandleInput(rawInput: string): ParsedInstagramHandle {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Please enter your Instagram @username or profile link." };
  }

  if (trimmed.length > 300) {
    return { ok: false, error: "Input is too long. Enter an Instagram handle or profile URL." };
  }

  let candidateHandle = trimmed;

  const looksLikeUrl =
    trimmed.includes("://") ||
    trimmed.includes("/") ||
    /^(?:www\.|m\.)?instagram\.com/i.test(trimmed);

  if (looksLikeUrl) {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(withScheme);
    } catch {
      return { ok: false, error: "Invalid Instagram profile URL format." };
    }

    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return { ok: false, error: "Only standard Instagram profile URLs are allowed." };
    }

    if (parsedUrl.username || parsedUrl.password || parsedUrl.port) {
      return { ok: false, error: "Instagram profile URL must not include credentials or custom ports." };
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (!ALLOWED_INSTAGRAM_HOSTS.has(hostname)) {
      return { ok: false, error: "Please provide a valid instagram.com profile URL or @username." };
    }

    const segments = parsedUrl.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length === 0) {
      return {
        ok: false,
        error: "Profile URL is missing your Instagram username (e.g. https://instagram.com/yourhandle).",
      };
    }

    candidateHandle = segments[0];
  }

  const normalized = candidateHandle.replace(/^@+/, "").trim().toLowerCase();

  if (!normalized || !HANDLE_REGEX.test(normalized)) {
    return {
      ok: false,
      error: "Instagram usernames may only contain letters, numbers, periods, and underscores (max 30 chars).",
    };
  }

  if (
    RESERVED_IG_SEGMENTS.has(normalized) ||
    normalized.startsWith(".") ||
    normalized.endsWith(".") ||
    normalized.includes("..")
  ) {
    return {
      ok: false,
      error: "Please enter your actual Instagram account @username (not a post, reel, or system link).",
    };
  }

  return {
    ok: true,
    username: normalized,
    profileUrl: buildSafeInstagramProfileUrl(normalized),
  };
}
