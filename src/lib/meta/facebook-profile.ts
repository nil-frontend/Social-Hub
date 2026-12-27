/**
 * Strict, zero-SSRF parser for Facebook numeric Profile IDs, usernames, or profile URLs.
 * Never performs server-side HTTP fetches; reconstructs canonical URLs strictly
 * from validated IDs or usernames.
 */

const ALLOWED_FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
  "fb.com",
  "www.fb.com",
]);

const RESERVED_FB_SEGMENTS = new Set([
  "login",
  "logout",
  "recover",
  "r",
  "reg",
  "home",
  "groups",
  "pages",
  "watch",
  "reel",
  "reels",
  "stories",
  "photo",
  "photos",
  "video",
  "videos",
  "posts",
  "share",
  "sharer",
  "dialog",
  "marketplace",
  "events",
  "gaming",
  "friends",
  "messages",
  "notifications",
  "settings",
  "help",
  "privacy",
  "terms",
  "policies",
  "about",
  "business",
  "ads",
  "adsmanager",
  "developers",
  "developer",
  "l",
  "l.php",
  "plugins",
  "people",
  "me",
  "profile.php",
  "sharer.php",
  "login.php",
  "recover.php",
  "permalink.php",
  "story.php",
  "photo.php",
  "video.php",
  "index.php",
]);

const NUMERIC_ID_REGEX = /^[0-9]{5,25}$/;
const DIGITS_ONLY_REGEX = /^[0-9]+$/;
const USERNAME_REGEX = /^[a-z0-9][a-z0-9.]{3,48}[a-z0-9]$/;

export type ParsedFacebookProfile =
  | {
      ok: true;
      profileId: string;
      isNumericId: boolean;
      profileUrl: string;
    }
  | {
      ok: false;
      error: string;
    };

export function isValidFacebookProfileIdentifier(value: string): boolean {
  const clean = (value || "").trim().toLowerCase();
  if (NUMERIC_ID_REGEX.test(clean)) return true;
  if (
    !DIGITS_ONLY_REGEX.test(clean) &&
    USERNAME_REGEX.test(clean) &&
    !clean.includes("..") &&
    !RESERVED_FB_SEGMENTS.has(clean)
  ) {
    return true;
  }
  return false;
}

export function buildSafeFacebookProfileUrl(profileId: string): string {
  const clean = (profileId || "").trim().toLowerCase();
  if (NUMERIC_ID_REGEX.test(clean)) {
    return `https://www.facebook.com/profile.php?id=${encodeURIComponent(clean)}`;
  }
  if (
    !DIGITS_ONLY_REGEX.test(clean) &&
    USERNAME_REGEX.test(clean) &&
    !clean.includes("..") &&
    !RESERVED_FB_SEGMENTS.has(clean)
  ) {
    return `https://www.facebook.com/${encodeURIComponent(clean)}`;
  }
  return "https://www.facebook.com/";
}

export function formatFacebookProfileDisplay(profileId: string): string {
  const clean = (profileId || "").trim();
  if (NUMERIC_ID_REGEX.test(clean)) {
    return `ID: ${clean}`;
  }
  return clean;
}

export function parseFacebookProfileInput(rawInput: string): ParsedFacebookProfile {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Please enter your Facebook Profile ID, username, or profile link.",
    };
  }

  if (trimmed.length > 300) {
    return {
      ok: false,
      error: "Input is too long. Enter a Facebook Profile ID, username, or profile URL.",
    };
  }

  // Strip optional leading `id:` / `fb:` prefix or `@`
  let candidate = trimmed;

  const looksLikeUrl =
    trimmed.includes("://") ||
    trimmed.includes("/") ||
    /^(?:www\.|m\.|mbasic\.|web\.)?(?:facebook|fb)\.com/i.test(trimmed);

  if (looksLikeUrl) {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(withScheme);
    } catch {
      return { ok: false, error: "Invalid Facebook profile URL format." };
    }

    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return { ok: false, error: "Only standard Facebook profile URLs are allowed." };
    }

    if (parsedUrl.username || parsedUrl.password || parsedUrl.port) {
      return {
        ok: false,
        error: "Facebook profile URL must not include credentials or custom ports.",
      };
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (!ALLOWED_FACEBOOK_HOSTS.has(hostname)) {
      return {
        ok: false,
        error: "Please provide a valid facebook.com profile URL, numeric Profile ID, or username.",
      };
    }

    const segments = parsedUrl.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);

    const first = (segments[0] || "").toLowerCase();

    if (!first) {
      return {
        ok: false,
        error:
          "Profile URL is missing your Facebook ID or username (e.g. https://www.facebook.com/profile.php?id=100001234567890).",
      };
    }

    if (first === "profile.php") {
      const idParam = (parsedUrl.searchParams.get("id") || "").trim();
      if (!NUMERIC_ID_REGEX.test(idParam)) {
        return {
          ok: false,
          error:
            "Missing or invalid numeric id parameter in profile.php link (expected 5–25 digits).",
        };
      }
      candidate = idParam;
    } else if (first === "people") {
      // e.g. https://www.facebook.com/people/John-Doe/100001234567890/
      if (segments.length >= 3 && NUMERIC_ID_REGEX.test(segments[2])) {
        candidate = segments[2];
      } else {
        return {
          ok: false,
          error:
            "Missing or invalid numeric Profile ID in /people/ link (expected 5–25 digits).",
        };
      }
    } else if (RESERVED_FB_SEGMENTS.has(first)) {
      return {
        ok: false,
        error:
          "Please enter your personal Facebook profile link or numeric Profile ID (not a post, reel, group, or system link).",
      };
    } else {
      candidate = segments[0].replace(/^@+/, "");
    }
  } else {
    candidate = candidate.replace(/^@+/, "").replace(/^(?:id|fb)\s*[:=]\s*/i, "").trim();
  }

  const normalized = candidate.toLowerCase();

  if (NUMERIC_ID_REGEX.test(normalized)) {
    return {
      ok: true,
      profileId: normalized,
      isNumericId: true,
      profileUrl: buildSafeFacebookProfileUrl(normalized),
    };
  }

  if (
    DIGITS_ONLY_REGEX.test(normalized) ||
    !USERNAME_REGEX.test(normalized) ||
    normalized.includes("..") ||
    RESERVED_FB_SEGMENTS.has(normalized)
  ) {
    return {
      ok: false,
      error:
        "Enter a valid numeric Facebook Profile ID (5–25 digits), username (5–50 letters/numbers/periods), or facebook.com profile URL.",
    };
  }

  return {
    ok: true,
    profileId: normalized,
    isNumericId: false,
    profileUrl: buildSafeFacebookProfileUrl(normalized),
  };
}
