function appendDebugLog(msg: string) {
  if (process.env.NODE_ENV !== "production") {
    console.log(`[Instagram OAuth] ${msg}`);
  }
}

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

export interface InstagramAccountInfo {
  id: string;
  username: string;
  avatarUrl: string | null;
  linkedPageId: string;
  accessToken: string;
}

export interface MetaAccountsDiscoveryResult {
  pages: FacebookPageAccount[];
  instagramAccounts: InstagramAccountInfo[];
}

const META_GRAPH_VERSION = "v21.0";
const META_AUTH_ENDPOINT = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const META_GRAPH_BASE_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

/**
 * Facebook-specific permissions: manage Pages, publish videos, and read Page insights.
 */
export const FACEBOOK_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "read_insights",
].join(",");

/**
 * Instagram-specific permissions: publish Reels, manage accounts, and read Reel/account insights.
 */
export const INSTAGRAM_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "pages_show_list",
].join(",");

/**
 * Combined legacy scopes for backward compatibility.
 */
export const REQUIRED_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "read_insights",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
].join(",");

/**
 * Helper to normalize and enforce HTTPS on production domains.
 * When NEXT_PUBLIC_APP_URL is a public https domain, it is always preferred
 * because Meta in Live mode rejects insecure http://localhost redirect URIs.
 */
function isLoopbackDomain(raw: string): boolean {
  try {
    const u = new URL(raw.includes("://") ? raw : `http://${raw}`);
    const h = u.hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Helper to normalize and enforce HTTPS on production domains.
 */
function normalizeDomain(requestOrigin?: string): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (envUrl && !isLoopbackDomain(envUrl)) {
    let clean = envUrl;
    if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
      clean = `https://${clean}`;
    } else if (clean.startsWith("http://")) {
      clean = clean.replace(/^http:\/\//, "https://");
    }
    return clean.replace(/\/$/, "");
  }

  let appUrl = (envUrl || requestOrigin || "http://localhost:3000").trim();

  if (isLoopbackDomain(appUrl)) {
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

  return appUrl.replace(/\/$/, "");
}

export function getMetaCredentials(): { appId: string; appSecret: string } {
  const appId = (process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || "").trim();
  const appSecret = (process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || "").trim();

  if (!appId || !appSecret || appId === "placeholder-meta-app-id") {
    throw new Error("Meta App ID or App Secret missing from environment variables.");
  }

  return { appId, appSecret };
}

/**
 * Returns credentials for Facebook OAuth.
 * Checks FACEBOOK_APP_ID/SECRET first, falling back to META_APP_ID/SECRET.
 */
export function getFacebookCredentials(): { appId: string; appSecret: string } {
  const appId = (process.env.FACEBOOK_APP_ID || process.env.META_APP_ID || "").trim();
  const appSecret = (process.env.FACEBOOK_APP_SECRET || process.env.META_APP_SECRET || "").trim();

  if (
    !appId ||
    !appSecret ||
    appId === "placeholder-meta-app-id" ||
    appId === "placeholder-facebook-app-id"
  ) {
    throw new Error(
      "Facebook App credentials not found. Set FACEBOOK_APP_ID and FACEBOOK_APP_SECRET (or META_APP_ID/SECRET)."
    );
  }

  return { appId, appSecret };
}

/**
 * Returns credentials for Instagram OAuth.
 * Checks INSTAGRAM_APP_ID/SECRET first, falling back to META_APP_ID/SECRET.
 */
export function getInstagramCredentials(): { appId: string; appSecret: string } {
  const appId = (process.env.INSTAGRAM_APP_ID || process.env.META_APP_ID || "").trim();
  const appSecret = (process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || "").trim();

  if (
    !appId ||
    !appSecret ||
    appId === "placeholder-meta-app-id" ||
    appId === "placeholder-instagram-app-id"
  ) {
    throw new Error(
      "Instagram App credentials not found. Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET (or META_APP_ID/SECRET)."
    );
  }

  return { appId, appSecret };
}

/**
 * Returns redirect URI for Facebook OAuth callback.
 */
export function getFacebookRedirectUri(requestOrigin?: string): string {
  const base = normalizeDomain(requestOrigin);
  return `${base}/api/auth/facebook/callback`;
}

/**
 * Returns redirect URI for Instagram OAuth callback.
 */
export function getInstagramRedirectUri(requestOrigin?: string): string {
  const base = normalizeDomain(requestOrigin);
  return `${base}/api/auth/instagram/callback`;
}

/**
 * Returns redirect URI for legacy Meta OAuth callback.
 */
export function getMetaRedirectUri(requestOrigin?: string): string {
  const base = normalizeDomain(requestOrigin);
  return `${base}/api/auth/meta/callback`;
}

/**
 * Generates the dedicated Facebook OAuth authorization URL.
 */
export function getFacebookAuthUrl(state: string, requestOrigin?: string): string {
  const { appId } = getFacebookCredentials();
  const redirectUri = getFacebookRedirectUri(requestOrigin);

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: FACEBOOK_SCOPES,
    response_type: "code",
  });

  return `${META_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Generates the dedicated Instagram OAuth authorization URL.
 */
export function getInstagramAuthUrl(state: string, requestOrigin?: string): string {
  const { appId } = getInstagramCredentials();
  const redirectUri = getInstagramRedirectUri(requestOrigin);
  const configId = process.env.INSTAGRAM_CONFIG_ID;

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    response_type: "code",
  });

  if (configId) {
    params.set("config_id", configId);
    params.set("override_default_response_type", "true");
  } else {
    params.set("scope", INSTAGRAM_SCOPES);
  }

  return `${META_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Marks pending/invited Instagram tester requests as connected once OAuth completes
 * with a matching Instagram handle.
 */
export async function syncConnectedInstagramTesterRequests(
  admin: { from: (table: string) => any },
  userId: string,
  usernames: (string | null | undefined)[]
): Promise<void> {
  const handles = Array.from(
    new Set(
      usernames
        .map((u) => (u || "").trim().toLowerCase().replace(/^@+/, ""))
        .filter(Boolean)
    )
  );
  if (handles.length === 0) return;

  const now = new Date().toISOString();
  const { error } = await admin
    .from("instagram_tester_requests")
    .update({
      status: "connected",
      connected_at: now,
      updated_at: now,
    })
    .eq("user_id", userId)
    .in("instagram_username", handles)
    .in("status", ["pending_admin", "invite_sent"]);

  if (error) {
    console.warn("[Instagram OAuth] Failed to auto-resolve tester request:", error);
  }
}

/**
 * Best-effort auto-resolution for Facebook Tester requests when Meta's `/me`
 * identifier matches a submitted `facebook_profile_id`.
 * Note: Meta returns an app-scoped ID that may differ from a user's global profile ID,
 * so unmatched requests can still be marked Connected manually by an admin.
 */
export async function syncConnectedFacebookTesterRequests(
  admin: { from: (table: string) => any },
  userId: string,
  userAccessToken: string
): Promise<void> {
  try {
    const { data: activeRows, error: lookupErr } = await admin
      .from("facebook_tester_requests")
      .select("facebook_profile_id")
      .eq("user_id", userId)
      .in("status", ["pending_admin", "invite_sent"])
      .limit(20);

    if (lookupErr) {
      console.warn("[Facebook OAuth] Failed checking active tester requests:", lookupErr.message);
      return;
    }

    const hasNumericActive = Array.isArray(activeRows)
      ? activeRows.some((r: { facebook_profile_id?: string }) =>
          /^[0-9]{5,25}$/.test(String(r?.facebook_profile_id || ""))
        )
      : false;
    if (!hasNumericActive) return;

    const meRes = await fetch(`${META_GRAPH_BASE_URL}/me?fields=id`, {
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!meRes.ok) {
      const errBody = (await meRes.json().catch(() => null)) as {
        error?: { code?: number };
      } | null;
      console.warn(
        `[Facebook OAuth] /me lookup failed during tester sync: status=${meRes.status} code=${errBody?.error?.code ?? "unknown"}`
      );
      return;
    }

    const meJson = (await meRes.json().catch(() => null)) as { id?: unknown } | null;
    const rawId = typeof meJson?.id === "string" ? meJson.id.trim().toLowerCase() : "";
    if (!/^[0-9]{5,25}$/.test(rawId)) return;

    const now = new Date().toISOString();
    const { error } = await admin
      .from("facebook_tester_requests")
      .update({
        status: "connected",
        connected_at: now,
        updated_at: now,
      })
      .eq("user_id", userId)
      .eq("facebook_profile_id", rawId)
      .in("status", ["pending_admin", "invite_sent"]);

    if (error) {
      console.warn("[Facebook OAuth] Failed to auto-resolve tester request:", error);
    }
  } catch (err) {
    console.warn(
      "[Facebook OAuth] Skipped tester request auto-sync:",
      err instanceof Error ? err.message : "unknown"
    );
  }
}

/**
 * Generates the combined Meta OAuth 2.0 authorization URL (legacy).
 */
export function getMetaAuthUrl(state: string, requestOrigin?: string): string {
  const appId = process.env.META_APP_ID;
  if (!appId || appId === "placeholder-meta-app-id") {
    throw new Error(
      "META_APP_ID is not configured in .env.local. Follow docs/setup-guides/META_GRAPH_API_SETUP_GUIDE.md to obtain credentials."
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
  redirectUri: string,
  credentials?: { appId?: string; appSecret?: string }
): Promise<MetaTokenResponse> {
  const appId = credentials?.appId || process.env.FACEBOOK_APP_ID || process.env.META_APP_ID;
  const appSecret = credentials?.appSecret || process.env.FACEBOOK_APP_SECRET || process.env.META_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error("Meta / Facebook App ID or App Secret missing from environment variables.");
  }

  const body = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });

  const res = await fetch(`${META_GRAPH_BASE_URL}/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `OAuth token exchange failed with status ${res.status}`);
  }

  return res.json();
}

/**
 * Exchanges a short-lived user access token for a long-lived user access token (valid 60 days).
 */
export async function exchangeForLongLivedUserToken(
  shortLivedToken: string,
  credentials?: { appId?: string; appSecret?: string }
): Promise<MetaTokenResponse> {
  const appId = credentials?.appId || process.env.FACEBOOK_APP_ID || process.env.META_APP_ID;
  const appSecret = credentials?.appSecret || process.env.FACEBOOK_APP_SECRET || process.env.META_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error("Meta / Facebook App ID or App Secret missing from environment variables.");
  }

  const body = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLivedToken,
  });

  const res = await fetch(`${META_GRAPH_BASE_URL}/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Failed to exchange for long-lived OAuth token (${res.status})`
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

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${userAccessToken}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Failed to fetch accounts from Graph API (${res.status})`
    );
  }

  const json = await res.json();
  const rawPages: any[] = json.data || [];

  const pages: FacebookPageAccount[] = [];
  const instagramAccounts: InstagramAccountInfo[] = [];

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

/**
 * Discovers ONLY Facebook Pages.
 */
export async function fetchFacebookPagesOnly(
  userAccessToken: string
): Promise<FacebookPageAccount[]> {
  const { pages } = await fetchFacebookPagesAndInstagram(userAccessToken);
  return pages;
}

/**
 * Discovers ONLY verified Instagram Professional / Creator accounts.
 * Uses a 5-tier discovery pipeline to support direct Instagram logins,
 * Meta Unified Logins with granular target_ids, and Page-linked accounts.
 */
export async function fetchInstagramAccountsOnly(
  userAccessToken: string,
  credentials?: { appId?: string; appSecret?: string }
): Promise<InstagramAccountInfo[]> {
  const instagramAccounts: InstagramAccountInfo[] = [];

  const creds = credentials || getInstagramCredentials();
  const appId = creds.appId;
  const appSecret = creds.appSecret;

  appendDebugLog("Starting Instagram account discovery");

  // Tier 1 (Unified Login / SUAT): Query /me/assigned_instagram_accounts
  // In Meta's Unified Login, tokens are Business Integration System User Access Tokens (SUAT).
  // The official Meta endpoint to discover shared Instagram professional accounts is /me/assigned_instagram_accounts.
  try {
    const assignedUrl = new URL(`${META_GRAPH_BASE_URL}/me/assigned_instagram_accounts`);
    assignedUrl.searchParams.set("fields", "id,username,profile_picture_url");

    const assignedRes = await fetch(assignedUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const assignedText = await assignedRes.text();
    appendDebugLog(`Tier 1 /me/assigned_instagram_accounts (${assignedRes.status}): ${assignedText}`);

    if (assignedRes.ok) {
      const assignedJson = JSON.parse(assignedText);
      const accounts = assignedJson.data || [];
      for (const ig of accounts) {
        if (ig.id && ig.username && !instagramAccounts.some((a) => a.id === ig.id)) {
          instagramAccounts.push({
            id: ig.id,
            username: ig.username,
            avatarUrl: ig.profile_picture_url || null,
            linkedPageId: ig.id,
            accessToken: userAccessToken,
          });
        }
      }

      if (instagramAccounts.length > 0) {
        appendDebugLog(`Tier 1 (assigned_instagram_accounts) discovered ${instagramAccounts.length} account(s)!`);
        return instagramAccounts;
      }
    }
  } catch (err: any) {
    appendDebugLog(`Tier 1 assigned_instagram_accounts error: ${err?.message}`);
  }

  // Tier 2 (Unified Login Business Client): Query /me?fields=client_business_id
  try {
    const meClientUrl = new URL(`${META_GRAPH_BASE_URL}/me`);
    meClientUrl.searchParams.set("fields", "client_business_id");

    const meClientRes = await fetch(meClientUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (meClientRes.ok) {
      const meClientJson = await meClientRes.json();
      const bizId = meClientJson.client_business_id;
      if (bizId) {
        appendDebugLog(`Tier 2 found client_business_id: ${bizId}`);
        // Check instagram_accounts on business
        const bizIgUrl = new URL(`${META_GRAPH_BASE_URL}/${bizId}/instagram_accounts`);
        bizIgUrl.searchParams.set("fields", "id,username,profile_picture_url");

        const bizIgRes = await fetch(bizIgUrl.toString(), {
          method: "GET",
          headers: {
            Authorization: `Bearer ${userAccessToken}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        });
        const bizIgText = await bizIgRes.text();
        appendDebugLog(`Tier 2 ${bizId}/instagram_accounts (${bizIgRes.status}): ${bizIgText}`);

        if (bizIgRes.ok) {
          const bizIgJson = JSON.parse(bizIgText);
          for (const ig of bizIgJson.data || []) {
            if (ig.id && ig.username && !instagramAccounts.some((a) => a.id === ig.id)) {
              instagramAccounts.push({
                id: ig.id,
                username: ig.username,
                avatarUrl: ig.profile_picture_url || null,
                linkedPageId: bizId,
                accessToken: userAccessToken,
              });
            }
          }
          if (instagramAccounts.length > 0) {
            appendDebugLog(`Tier 2 discovered ${instagramAccounts.length} account(s) via client_business_id!`);
            return instagramAccounts;
          }
        }
      }
    }
  } catch (err: any) {
    appendDebugLog(`Tier 2 client_business_id error: ${err?.message}`);
  }

  // Tier 3: Inspect token via /debug_token to extract exact target_ids from granular_scopes
  if (appId && appSecret) {
    try {
      const debugUrl = new URL(`${META_GRAPH_BASE_URL}/debug_token`);
      debugUrl.searchParams.set("input_token", userAccessToken);

      const debugRes = await fetch(debugUrl.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${appId}|${appSecret}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });
      appendDebugLog(`Tier 3 debug_token status: ${debugRes.status}`);

      if (debugRes.ok) {
        const debugJson = await debugRes.json();
        const data = debugJson.data || {};
        appendDebugLog(`Tier 3 debug_token data: ${JSON.stringify(data)}`);

        const granularScopes = data.granular_scopes || [];
        const targetIds = new Set<string>();

        for (const gs of granularScopes) {
          if (gs.target_ids && Array.isArray(gs.target_ids)) {
            for (const tid of gs.target_ids) {
              targetIds.add(String(tid));
            }
          }
        }

        // Also check if user_id or target_ids at root
        if (data.target_ids && Array.isArray(data.target_ids)) {
          for (const tid of data.target_ids) {
            targetIds.add(String(tid));
          }
        }
        if (data.user_id) {
          targetIds.add(String(data.user_id));
        }

        appendDebugLog(`Tier 3 resolved target_ids: ${Array.from(targetIds).join(", ")}`);

        // For each target ID, fetch profile details directly (NO 'name' field as IGUser rejects it with #100)
        for (const tid of targetIds) {
          try {
            const igNodeUrl = new URL(`${META_GRAPH_BASE_URL}/${tid}`);
            igNodeUrl.searchParams.set("fields", "id,username,profile_picture_url");

            const nodeRes = await fetch(igNodeUrl.toString(), {
              method: "GET",
              headers: {
                Authorization: `Bearer ${userAccessToken}`,
                Accept: "application/json",
              },
              signal: AbortSignal.timeout(15_000),
            });
            const nodeText = await nodeRes.text();
            appendDebugLog(`Tier 3 target_id ${tid} response (${nodeRes.status}): ${nodeText}`);

            if (nodeRes.ok) {
              const nodeData = JSON.parse(nodeText);
              if (nodeData.id && nodeData.username) {
                instagramAccounts.push({
                  id: nodeData.id,
                  username: nodeData.username,
                  avatarUrl: nodeData.profile_picture_url || null,
                  linkedPageId: nodeData.id,
                  accessToken: userAccessToken,
                });
              }
            }
          } catch (nodeErr: any) {
            appendDebugLog(`Error resolving target_id ${tid}: ${nodeErr?.message}`);
          }
        }

        if (instagramAccounts.length > 0) {
          appendDebugLog(`Tier 3 successfully found ${instagramAccounts.length} Instagram account(s)!`);
          return instagramAccounts;
        }
      }
    } catch (debugErr: any) {
      appendDebugLog(`debug_token resolution failed: ${debugErr?.message}`);
    }
  }

  // Tier 4: Direct Instagram User Endpoint (graph.instagram.com/me)
  try {
    const igDirectUrl = new URL("https://graph.instagram.com/v21.0/me");
    igDirectUrl.searchParams.set("fields", "id,username,profile_picture_url");

    const igDirectRes = await fetch(igDirectUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const igDirectText = await igDirectRes.text();
    appendDebugLog(`Tier 4 graph.instagram.com/me (${igDirectRes.status}): ${igDirectText}`);

    if (igDirectRes.ok) {
      const igUser = JSON.parse(igDirectText);
      if (igUser.id && igUser.username) {
        instagramAccounts.push({
          id: igUser.id,
          username: igUser.username,
          avatarUrl: igUser.profile_picture_url || null,
          linkedPageId: igUser.id,
          accessToken: userAccessToken,
        });
        return instagramAccounts;
      }
    }
  } catch (err: any) {
    appendDebugLog(`Tier 4 failed: ${err?.message}`);
  }

  // Tier 5: Check Facebook Pages with linked Instagram business account (/me/accounts)
  try {
    const { pages, instagramAccounts: pageIgAccounts } = await fetchFacebookPagesAndInstagram(userAccessToken);
    if (pageIgAccounts.length > 0) {
      appendDebugLog(`Tier 5 found ${pageIgAccounts.length} Instagram account(s) via Pages.`);
      return pageIgAccounts;
    }
  } catch (err) {
    console.warn("Facebook Pages Instagram lookup failed:", err);
  }

  // Tier 6: Fallback to Graph API /me?fields=instagram_business_accounts,instagram_accounts
  try {
    const meUrl = new URL(`${META_GRAPH_BASE_URL}/me`);
    meUrl.searchParams.set(
      "fields",
      "id,name,instagram_business_accounts{id,username,profile_picture_url},instagram_accounts{id,username,profile_picture_url}"
    );

    const meRes = await fetch(meUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (meRes.ok) {
      const meJson = await meRes.json();
      const accountsList = [
        ...(meJson.instagram_business_accounts?.data || []),
        ...(meJson.instagram_accounts?.data || []),
      ];
      for (const ig of accountsList) {
        if (ig.id && ig.username && !instagramAccounts.some((a) => a.id === ig.id)) {
          instagramAccounts.push({
            id: ig.id,
            username: ig.username,
            avatarUrl: ig.profile_picture_url || null,
            linkedPageId: meJson.id,
            accessToken: userAccessToken,
          });
        }
      }
      if (instagramAccounts.length > 0) {
        return instagramAccounts;
      }
    }
  } catch (err) {
    console.warn("/me fallback failed:", err);
  }

  // Tier 7: Fallback to Meta Business Portfolio /me/businesses
  try {
    const bizUrl = new URL(`${META_GRAPH_BASE_URL}/me/businesses`);
    bizUrl.searchParams.set("fields", "id,name,instagram_accounts{id,username,profile_picture_url}");

    const bizRes = await fetch(bizUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${userAccessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (bizRes.ok) {
      const bizJson = await bizRes.json();
      const businesses = bizJson.data || [];
      for (const b of businesses) {
        if (b.instagram_accounts?.data) {
          for (const ig of b.instagram_accounts.data) {
            if (ig.id && ig.username && !instagramAccounts.some((a) => a.id === ig.id)) {
              instagramAccounts.push({
                id: ig.id,
                username: ig.username,
                avatarUrl: ig.profile_picture_url || null,
                linkedPageId: b.id,
                accessToken: userAccessToken,
              });
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn("Businesses fallback failed:", err);
  }

  // Tier 8: Direct probe of optional configured Instagram Account ID
  const candidateIds = [process.env.INSTAGRAM_ACCOUNT_ID?.trim()].filter(Boolean) as string[];

  for (const cid of candidateIds) {
    if (!instagramAccounts.some((a) => a.id === cid)) {
      try {
        const igNodeUrl = new URL(`${META_GRAPH_BASE_URL}/${cid}`);
        igNodeUrl.searchParams.set("fields", "id,username,profile_picture_url");

        const nodeRes = await fetch(igNodeUrl.toString(), {
          method: "GET",
          headers: {
            Authorization: `Bearer ${userAccessToken}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        });
        const nodeText = await nodeRes.text();
        appendDebugLog(`Tier 8 direct probe for ${cid} (${nodeRes.status}): ${nodeText}`);

        if (nodeRes.ok) {
          const nodeData = JSON.parse(nodeText);
          if (nodeData.id && nodeData.username) {
            instagramAccounts.push({
              id: nodeData.id,
              username: nodeData.username,
              avatarUrl: nodeData.profile_picture_url || null,
              linkedPageId: nodeData.id,
              accessToken: userAccessToken,
            });
            appendDebugLog(`Tier 8 successfully verified and linked candidate account: ${nodeData.username} (${nodeData.id})`);
            return instagramAccounts;
          }
        }
      } catch (nodeErr: any) {
        appendDebugLog(`Tier 8 probe error for ${cid}: ${nodeErr?.message}`);
      }
    }
  }

  return instagramAccounts;
}

export interface FreshMetaAvatarResult {
  avatarUrl: string | null;
  metaErrorResponse?: unknown;
}

/**
 * Fetches a fresh CDN profile picture URL for a connected Facebook Page or Instagram account.
 * Passes the access token in the Authorization header so credentials stay out of query strings.
 */
export async function fetchFreshMetaAvatarUrl(
  platform: "facebook" | "instagram",
  platformAccountId: string,
  accessToken: string
): Promise<FreshMetaAvatarResult> {
  const cleanId = platformAccountId.trim();
  if (!cleanId || !/^[a-zA-Z0-9._-]+$/.test(cleanId)) {
    return { avatarUrl: null };
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };

  if (platform === "facebook") {
    const pageUrl = `${META_GRAPH_BASE_URL}/${encodeURIComponent(cleanId)}?fields=${encodeURIComponent("id,picture{url}")}`;
    const res = await fetch(pageUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return { avatarUrl: null, metaErrorResponse: json };
    }
    const url = typeof json?.picture?.data?.url === "string" ? json.picture.data.url : null;
    return { avatarUrl: url };
  }

  // Instagram: try Facebook Graph node first, then fall back to graph.instagram.com/me for IG Direct tokens
  const fbIgUrl = `${META_GRAPH_BASE_URL}/${encodeURIComponent(cleanId)}?fields=${encodeURIComponent("id,profile_picture_url")}`;
  const fbIgRes = await fetch(fbIgUrl, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  const fbIgJson = await fbIgRes.json().catch(() => null);
  if (fbIgRes.ok && typeof fbIgJson?.profile_picture_url === "string" && fbIgJson.profile_picture_url) {
    return { avatarUrl: fbIgJson.profile_picture_url };
  }

  const igDirectUrl = `https://graph.instagram.com/${META_GRAPH_VERSION}/me?fields=id,profile_picture_url`;
  const igDirectRes = await fetch(igDirectUrl, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  const igDirectJson = await igDirectRes.json().catch(() => null);
  if (
    igDirectRes.ok &&
    typeof igDirectJson?.profile_picture_url === "string" &&
    igDirectJson.profile_picture_url &&
    (!igDirectJson.id || String(igDirectJson.id) === cleanId)
  ) {
    return { avatarUrl: igDirectJson.profile_picture_url };
  }

  return {
    avatarUrl: null,
    metaErrorResponse: igDirectJson || fbIgJson,
  };
}
