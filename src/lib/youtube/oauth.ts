export type YouTubeOAuthErrorCode =
  | "youtube_no_channel"
  | "youtube_channel_suspended"
  | "youtube_account_closed"
  | "youtube_api_disabled"
  | "youtube_insufficient_permissions"
  | "youtube_quota_exceeded"
  | "youtube_token_expired"
  | "youtube_redirect_uri_mismatch"
  | "youtube_oauth_misconfigured"
  | "youtube_token_exchange_failed"
  | "youtube_profile_fetch_failed";

export class YouTubeOAuthError extends Error {
  readonly code: YouTubeOAuthErrorCode;

  constructor(code: YouTubeOAuthErrorCode, message: string) {
    super(message);
    this.name = "YouTubeOAuthError";
    this.code = code;
  }
}

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

export interface YouTubeChannelProfile {
  id: string;
  title: string;
  description: string;
  customUrl?: string;
  avatarUrl: string;
  subscriberCount: string;
}

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const YOUTUBE_CHANNELS_ENDPOINT = "https://www.googleapis.com/youtube/v3/channels";

const REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/userinfo.profile",
].join(" ");

function isLoopbackHostUrl(raw: string): boolean {
  try {
    const u = new URL(raw.includes("://") ? raw : `http://${raw}`);
    const h = u.hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Returns the configured redirect URI for the YouTube OAuth callback.
 * Automatically enforces https:// for any public/production domain.
 */
export function getRedirectUri(requestOrigin?: string): string {
  let appUrl = (process.env.NEXT_PUBLIC_APP_URL || requestOrigin || "http://localhost:3000").trim();

  if (isLoopbackHostUrl(appUrl)) {
    if (!appUrl.startsWith("http://") && !appUrl.startsWith("https://")) {
      appUrl = `http://${appUrl}`;
    }
  } else {
    if (appUrl.startsWith("http://")) {
      appUrl = appUrl.replace(/^http:\/\//, "https://");
    } else if (!appUrl.startsWith("https://")) {
      appUrl = `https://${appUrl}`;
    }
  }

  return `${appUrl.replace(/\/$/, "")}/api/auth/youtube/callback`;
}

/**
 * Generates the Google OAuth 2.0 authorization URL with CSRF state nonce.
 */
export function getGoogleAuthUrl(state: string, requestOrigin?: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || clientId === "placeholder-google-client-id" || !clientSecret) {
    throw new YouTubeOAuthError(
      "youtube_oauth_misconfigured",
      "GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not configured. Follow docs/setup-guides/GOOGLE_CLOUD_SETUP_GUIDE.md to obtain credentials."
    );
  }

  const redirectUri = getRedirectUri(requestOrigin);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: REQUIRED_SCOPES,
    access_type: "offline",
    prompt: "consent select_account",
    state: state,
  });

  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Exchanges the authorization code received in the callback for access and refresh tokens.
 */
export async function exchangeCodeForTokens(
  code: string,
  customRedirectUri?: string
): Promise<GoogleTokens> {
  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;
  const redirectUri = customRedirectUri || getRedirectUri();

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let tokenError = "";
    try {
      const parsed = JSON.parse(errorBody) as { error?: unknown };
      tokenError = typeof parsed?.error === "string" ? parsed.error.toLowerCase() : "";
    } catch {
      tokenError = "";
    }
    const safeTokenErr = tokenError.replace(/[^a-z0-9_]/g, "").slice(0, 48) || "unknown";
    console.error("Google token exchange failed:", response.status, safeTokenErr);

    if (tokenError === "invalid_grant") {
      throw new YouTubeOAuthError(
        "youtube_token_expired",
        "Google authorization code expired or was already used."
      );
    }
    if (tokenError === "redirect_uri_mismatch") {
      throw new YouTubeOAuthError(
        "youtube_redirect_uri_mismatch",
        "Google OAuth redirect URI mismatch."
      );
    }
    if (tokenError === "invalid_client" || tokenError === "unauthorized_client") {
      throw new YouTubeOAuthError(
        "youtube_oauth_misconfigured",
        "Google OAuth client credentials are invalid or unauthorized."
      );
    }
    throw new YouTubeOAuthError(
      "youtube_token_exchange_failed",
      `Failed to exchange Google OAuth code (HTTP ${response.status}).`
    );
  }

  return response.json();
}

/**
 * Fetches the primary YouTube channel profile associated with the access token.
 */
export async function fetchChannelProfile(accessToken: string): Promise<YouTubeChannelProfile> {
  const url = `${YOUTUBE_CHANNELS_ENDPOINT}?part=snippet,statistics&mine=true`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    const reasons = new Set<string>();
    try {
      const parsed = JSON.parse(errorBody) as {
        error?: {
          status?: string;
          errors?: Array<{ reason?: string }>;
          details?: Array<{ reason?: string }>;
        };
      };
      if (parsed?.error?.status) reasons.add(String(parsed.error.status).toLowerCase());
      for (const e of parsed?.error?.errors || []) {
        if (e?.reason) reasons.add(String(e.reason).toLowerCase());
      }
      for (const d of parsed?.error?.details || []) {
        if (d?.reason) reasons.add(String(d.reason).toLowerCase());
      }
    } catch {
      // ignore non-JSON body
    }
    console.error(
      "YouTube channels.list failed:",
      response.status,
      Array.from(reasons).slice(0, 5).join(",") || "unknown"
    );

    if (
      reasons.has("youtubesignuprequired") ||
      reasons.has("channelnotfound")
    ) {
      throw new YouTubeOAuthError(
        "youtube_no_channel",
        "No YouTube channel found for this Google account. Please create a channel first."
      );
    }
    if (reasons.has("channelsuspended")) {
      throw new YouTubeOAuthError(
        "youtube_channel_suspended",
        "This YouTube channel is suspended and cannot be connected."
      );
    }
    if (reasons.has("accountclosed")) {
      throw new YouTubeOAuthError(
        "youtube_account_closed",
        "This YouTube account is closed or deleted."
      );
    }
    if (
      reasons.has("accessnotconfigured") ||
      reasons.has("service_disabled")
    ) {
      throw new YouTubeOAuthError(
        "youtube_api_disabled",
        "YouTube Data API v3 is not enabled for this Google Cloud project."
      );
    }
    if (
      reasons.has("quotaexceeded") ||
      reasons.has("dailylimitexceeded") ||
      reasons.has("ratelimitexceeded") ||
      reasons.has("userratelimitexceeded") ||
      response.status === 429
    ) {
      throw new YouTubeOAuthError(
        "youtube_quota_exceeded",
        "YouTube API quota or rate limit has been reached. Please try again later."
      );
    }
    if (
      reasons.has("insufficientpermissions") ||
      reasons.has("access_token_scope_insufficient") ||
      reasons.has("permission_denied") ||
      reasons.has("forbidden")
    ) {
      throw new YouTubeOAuthError(
        "youtube_insufficient_permissions",
        "Required YouTube permissions were not granted during Google sign-in."
      );
    }
    if (
      response.status === 401 ||
      reasons.has("autherror") ||
      reasons.has("unauthenticated")
    ) {
      throw new YouTubeOAuthError(
        "youtube_token_exchange_failed",
        "Google rejected the access token while fetching the YouTube channel."
      );
    }
    throw new YouTubeOAuthError(
      "youtube_profile_fetch_failed",
      `Failed to fetch YouTube channel profile (HTTP ${response.status}).`
    );
  }

  const data = await response.json();

  if (!data.items || data.items.length === 0) {
    throw new YouTubeOAuthError(
      "youtube_no_channel",
      "No YouTube channel found for this Google account. Please create a channel first."
    );
  }

  const channel = data.items[0];
  if (!channel?.id || typeof channel.id !== "string") {
    throw new YouTubeOAuthError(
      "youtube_profile_fetch_failed",
      "Google returned an incomplete YouTube channel profile."
    );
  }
  const snippet = channel.snippet || {};
  const stats = channel.statistics || {};

  return {
    id: channel.id,
    title: snippet.title || "Untitled Channel",
    description: snippet.description || "",
    customUrl: snippet.customUrl || undefined,
    avatarUrl:
      snippet.thumbnails?.high?.url ||
      snippet.thumbnails?.medium?.url ||
      snippet.thumbnails?.default?.url ||
      "",
    subscriberCount: stats.subscriberCount || "0",
  };
}
