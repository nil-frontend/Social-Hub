import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exchangeCodeForTokens, fetchChannelProfile, getRedirectUri } from "@/lib/youtube/oauth";
import { encryptToken } from "@/lib/crypto";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { clearOAuthStateCookie, verifyOAuthStateCookie } from "@/lib/security/oauth-state";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";

const STATE_COOKIE = "youtube_oauth_state";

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

  const channelsUrl = new URL("/channels", origin);

  const ip = getClientIpFromHeaders(request.headers);
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CALLBACK, `oauth_cb:yt:${ip}`);
  if (!rl.allowed) {
    channelsUrl.searchParams.set("error", "Too many OAuth callback attempts. Please wait a moment.");
    return redirectWithClear(channelsUrl);
  }

  if (error) {
    console.error("Google OAuth returned error:", error);
    channelsUrl.searchParams.set("error", `google_${error}`);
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
      console.error("YouTube OAuth CSRF state mismatch.");
      channelsUrl.searchParams.set("error", "csrf_state_mismatch");
      return redirectWithClear(channelsUrl);
    }

    const redirectUri = getRedirectUri(origin);
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    const profile = await fetchChannelProfile(tokens.access_token);

    const encryptedAccessToken = encryptToken(tokens.access_token);
    const encryptedRefreshToken = tokens.refresh_token
      ? encryptToken(tokens.refresh_token)
      : undefined;
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

    const accountPayload: Record<string, unknown> = {
      user_id: user.id,
      platform: "youtube",
      platform_account_id: profile.id,
      account_name: profile.title,
      account_avatar_url: sanitizeSafeHttpsUrl(profile.avatarUrl),
      encrypted_access_token: encryptedAccessToken,
      token_expires_at: expiresAt,
      is_active: true,
      platform_metadata: {
        custom_url: profile.customUrl,
        subscriber_count: profile.subscriberCount,
        description: profile.description,
      },
      updated_at: new Date().toISOString(),
    };

    if (encryptedRefreshToken) {
      accountPayload.encrypted_refresh_token = encryptedRefreshToken;
    }

    const admin = createAdminClient();
    const { error: upsertError } = await admin
      .from("social_accounts")
      .upsert(accountPayload, {
        onConflict: "user_id,platform,platform_account_id",
      });

    if (upsertError) {
      console.error("Database upsert failed:", upsertError);
      throw upsertError;
    }

    const successUrl = new URL("/channels?success=channel_connected", origin);
    return redirectWithClear(successUrl);
  } catch (err: any) {
    console.error("Error completing YouTube OAuth connection:", err);
    channelsUrl.searchParams.set("error", err?.message || "channel_connect_failed");
    return redirectWithClear(channelsUrl);
  }
}
