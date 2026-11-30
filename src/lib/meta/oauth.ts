export interface MetaTokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
}

export interface FacebookPageAccount {
  id: string;
  name: string;
  category?: string;
  avatarUrl: string | null;
  accessToken: string;
  instagramBusinessAccount?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  } | null;
}

export interface MetaAccountsDiscoveryResult {
  pages: FacebookPageAccount[];
  instagramAccounts: {
    id: string;
    username: string;
    avatarUrl: string | null;
    linkedPageId: string;
    accessToken: string;
  }[];
}

const META_GRAPH_VERSION = "v21.0";
const META_AUTH_ENDPOINT = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const META_GRAPH_BASE_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

const REQUIRED_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
].join(",");

/**
 * Returns the configured redirect URI for the Meta OAuth callback.
 * Automatically enforces https:// for any public/production domain.
 */
export function getMetaRedirectUri(requestOrigin?: string): string {
  let appUrl = process.env.NEXT_PUBLIC_APP_URL || requestOrigin || "http://localhost:3000";
  appUrl = appUrl.trim();

  // If localhost or 127.0.0.1, keep http://
  if (appUrl.includes("localhost") || appUrl.includes("127.0.0.1")) {
    if (!appUrl.startsWith("http://") && !appUrl.startsWith("https://")) {
      appUrl = `http://${appUrl}`;
    }
  } else {
    // For all public domains, ALWAYS enforce https://
    if (appUrl.startsWith("http://")) {
      appUrl = appUrl.replace(/^http:\/\//, "https://");
    } else if (!appUrl.startsWith("https://")) {
      appUrl = `https://${appUrl}`;
    }
  }

  return `${appUrl.replace(/\/$/, "")}/api/auth/meta/callback`;
}

/**
 * Generates the Meta OAuth 2.0 authorization URL with CSRF state nonce.
 */
export function getMetaAuthUrl(state: string, requestOrigin?: string): string {
  const appId = process.env.META_APP_ID;
  if (!appId || appId === "placeholder-meta-app-id") {
    throw new Error(
      "META_APP_ID is not configured in .env.local. Follow docs/META_GRAPH_API_SETUP_GUIDE.md to obtain credentials."
    );
  }

  const redirectUri = getMetaRedirectUri(requestOrigin);

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: REQUIRED_SCOPES,
    response_type: "code",
  });

  return `${META_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Exchanges the temporary authorization code for a short-lived user access token.
 */
export async function exchangeCodeForUserToken(
  code: string,
  redirectUri: string
): Promise<MetaTokenResponse> {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error("META_APP_ID or META_APP_SECRET missing from environment variables.");
  }

  const url = new URL(`${META_GRAPH_BASE_URL}/oauth/access_token`);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("code", code);

  const res = await fetch(url.toString(), { method: "GET" });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Meta token exchange failed with status ${res.status}`);
  }

  return res.json();
}

/**
 * Exchanges a short-lived user access token for a long-lived user access token (valid 60 days).
 */
export async function exchangeForLongLivedUserToken(
  shortLivedToken: string
): Promise<MetaTokenResponse> {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error("META_APP_ID or META_APP_SECRET missing from environment variables.");
  }

  const url = new URL(`${META_GRAPH_BASE_URL}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("fb_exchange_token", shortLivedToken);

  const res = await fetch(url.toString(), { method: "GET" });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Failed to exchange for long-lived Meta token (${res.status})`
    );
  }

  return res.json();
}

/**
 * Discovers all Facebook Pages managed by the user along with their permanent Page Access Tokens
 * and linked Instagram Professional / Creator accounts.
 */
export async function fetchFacebookPagesAndInstagram(
  userAccessToken: string
): Promise<MetaAccountsDiscoveryResult> {
  const url = new URL(`${META_GRAPH_BASE_URL}/me/accounts`);
  url.searchParams.set(
    "fields",
    "id,name,picture{url},access_token,category,instagram_business_account{id,username,profile_picture_url}"
  );
  url.searchParams.set("access_token", userAccessToken);

  const res = await fetch(url.toString(), { method: "GET" });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Failed to fetch Facebook Pages from Graph API (${res.status})`
    );
  }

  const json = await res.json();
  const rawPages: any[] = json.data || [];

  const pages: FacebookPageAccount[] = [];
  const instagramAccounts: {
    id: string;
    username: string;
    avatarUrl: string | null;
    linkedPageId: string;
    accessToken: string;
  }[] = [];

  for (const p of rawPages) {
    const pageAccount: FacebookPageAccount = {
      id: p.id,
      name: p.name,
      category: p.category || "Facebook Page",
      avatarUrl: p.picture?.data?.url || null,
      accessToken: p.access_token,
      instagramBusinessAccount: null,
    };

    if (p.instagram_business_account) {
      pageAccount.instagramBusinessAccount = {
        id: p.instagram_business_account.id,
        username: p.instagram_business_account.username,
        avatarUrl: p.instagram_business_account.profile_picture_url || null,
      };

      instagramAccounts.push({
        id: p.instagram_business_account.id,
        username: p.instagram_business_account.username,
        avatarUrl: p.instagram_business_account.profile_picture_url || null,
        linkedPageId: p.id,
        accessToken: p.access_token,
      });
    }

    pages.push(pageAccount);
  }

  return { pages, instagramAccounts };
}
