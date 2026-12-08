import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getInstagramRedirectUri,
  getInstagramCredentials,
  exchangeCodeForUserToken,
  exchangeForLongLivedUserToken,
  fetchInstagramAccountsOnly,
  syncConnectedInstagramTesterRequests,
} from "@/lib/meta/oauth";
import { encryptToken } from "@/lib/crypto";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { clearOAuthStateCookie, verifyOAuthStateCookie } from "@/lib/security/oauth-state";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";

const STATE_COOKIE = "ig_oauth_state";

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
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CALLBACK, `oauth_cb:ig:${ip}`);
  if (!rl.allowed) {
    channelsUrl.searchParams.set("error", "Too many OAuth callback attempts. Please wait a moment.");
    return redirectWithClear(channelsUrl);
  }

  if (error) {
    console.error("Instagram OAuth returned error:", error, errorDescription);
    channelsUrl.searchParams.set("error", `instagram_${error}`);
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
      console.error("Instagram OAuth CSRF state mismatch.");
      channelsUrl.searchParams.set("error", "csrf_state_mismatch");
      return redirectWithClear(channelsUrl);
    }

    const creds = getInstagramCredentials();
    const redirectUri = getInstagramRedirectUri(origin);

    const shortLived = await exchangeCodeForUserToken(code, redirectUri, creds);
    const longLived = await exchangeForLongLivedUserToken(shortLived.access_token, creds);

    let instagramAccounts = await fetchInstagramAccountsOnly(longLived.access_token, creds);
    let tokenToPersist = longLived.access_token;

    if (instagramAccounts.length === 0) {
      const shortAccounts = await fetchInstagramAccountsOnly(shortLived.access_token, creds);
      if (shortAccounts.length > 0) {
        instagramAccounts = shortAccounts;
        tokenToPersist = shortLived.access_token;
      }
    }

    if (instagramAccounts.length === 0) {
      console.error("[Instagram OAuth Callback] No Instagram accounts discovered.");
      channelsUrl.searchParams.set(
        "error",
        "No Instagram account could be discovered for this token. Please ensure that when the Meta dialog opens, you open the Instagram account dropdown and select your Instagram Creator/Business account."
      );
      return redirectWithClear(channelsUrl);
    }

    const encryptedUserToken = encryptToken(tokenToPersist);
    const admin = createAdminClient();

    for (const ig of instagramAccounts) {
      const encryptedIgToken = encryptToken(ig.accessToken);

      const { error: upsertErr } = await admin
        .from("social_accounts")
        .upsert(
          {
            user_id: user.id,
            platform: "instagram",
            platform_account_id: ig.id,
            account_name: `@${ig.username}`,
            account_avatar_url: sanitizeSafeHttpsUrl(ig.avatarUrl),
            encrypted_access_token: encryptedIgToken,
            encrypted_refresh_token: encryptedUserToken,
            token_expires_at: null,
            platform_metadata: {
              instagram_id: ig.id,
              username: ig.username,
              linked_page_id: ig.linkedPageId,
            },
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "user_id,platform,platform_account_id",
          }
        );

      if (upsertErr) {
        console.error("Error upserting Instagram account:", upsertErr);
        throw upsertErr;
      }
    }

    await syncConnectedInstagramTesterRequests(
      admin,
      user.id,
      instagramAccounts.map((ig) => ig.username)
    );

    channelsUrl.searchParams.set("status", "instagram_connected");
    channelsUrl.searchParams.set("connected_instagram", String(instagramAccounts.length));
    return redirectWithClear(channelsUrl);
  } catch (err: any) {
    console.error("Error completing Instagram OAuth callback:", err);
    channelsUrl.searchParams.set(
      "error",
      err?.message || "instagram_oauth_callback_failed"
    );
    return redirectWithClear(channelsUrl);
  }
}
