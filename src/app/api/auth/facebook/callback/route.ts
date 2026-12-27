import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getFacebookRedirectUri,
  getFacebookCredentials,
  exchangeCodeForUserToken,
  exchangeForLongLivedUserToken,
  fetchFacebookPagesOnly,
  syncConnectedFacebookTesterRequests,
} from "@/lib/meta/oauth";
import { encryptToken } from "@/lib/crypto";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { clearOAuthStateCookie, verifyOAuthStateCookie } from "@/lib/security/oauth-state";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";

const STATE_COOKIE = "fb_oauth_state";

function redirectWithClear(url: URL) {
  const res = NextResponse.redirect(url);
  clearOAuthStateCookie(res, STATE_COOKIE);
  return res;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");

  const channelsUrl = new URL("/channels", origin);

  const ip = getClientIpFromHeaders(request.headers);
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CALLBACK, `oauth_cb:fb:${ip}`);
  if (!rl.allowed) {
    channelsUrl.searchParams.set("error", "Too many OAuth callback attempts. Please wait a moment.");
    return redirectWithClear(channelsUrl);
  }

  if (error) {
    console.error("Facebook OAuth returned error:", error, errorDescription);
    channelsUrl.searchParams.set("error", `facebook_${error}`);
    return redirectWithClear(channelsUrl);
  }

  if (!code || !state) {
    channelsUrl.searchParams.set("error", "missing_code_or_state");
    return redirectWithClear(channelsUrl);
  }

  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      channelsUrl.searchParams.set("error", auth.status === 401 ? "unauthenticated" : "account_restricted");
      return redirectWithClear(channelsUrl);
    }
    const { user } = auth;

    if (!verifyOAuthStateCookie(request, STATE_COOKIE, state, user.id)) {
      console.error("Facebook OAuth CSRF state mismatch.");
      channelsUrl.searchParams.set("error", "csrf_state_mismatch");
      return redirectWithClear(channelsUrl);
    }

    const creds = getFacebookCredentials();
    const redirectUri = getFacebookRedirectUri(origin);

    const shortLived = await exchangeCodeForUserToken(code, redirectUri, creds);
    const longLived = await exchangeForLongLivedUserToken(shortLived.access_token, creds);
    const pages = await fetchFacebookPagesOnly(longLived.access_token);

    if (pages.length === 0) {
      channelsUrl.searchParams.set(
        "error",
        "No Facebook Pages found. Ensure your Facebook account manages at least one Page."
      );
      return redirectWithClear(channelsUrl);
    }

    const encryptedUserToken = encryptToken(longLived.access_token);
    const admin = createAdminClient();

    for (const page of pages) {
      const encryptedPageToken = encryptToken(page.accessToken);

      const { error: upsertErr } = await admin
        .from("social_accounts")
        .upsert(
          {
            user_id: user.id,
            platform: "facebook",
            platform_account_id: page.id,
            account_name: page.name,
            account_avatar_url: sanitizeSafeHttpsUrl(page.avatarUrl),
            encrypted_access_token: encryptedPageToken,
            encrypted_refresh_token: encryptedUserToken,
            token_expires_at: null,
            platform_metadata: {
              page_id: page.id,
              category: page.category,
              linked_instagram_id: page.instagramBusinessAccount?.id || null,
            },
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "user_id,platform,platform_account_id",
          }
        );

      if (upsertErr) {
        console.error("Error upserting Facebook Page account:", upsertErr);
        throw upsertErr;
      }
    }

    await syncConnectedFacebookTesterRequests(admin, user.id, longLived.access_token);

    channelsUrl.searchParams.set("status", "facebook_connected");
    channelsUrl.searchParams.set("connected_pages", String(pages.length));
    return redirectWithClear(channelsUrl);
  } catch (err: unknown) {
    console.error("Error completing Facebook OAuth callback:", err);
    channelsUrl.searchParams.set("error", "facebook_oauth_callback_failed");
    return redirectWithClear(channelsUrl);
  }
}
