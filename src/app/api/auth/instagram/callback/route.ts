import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getInstagramRedirectUri,
  getInstagramCredentials,
  exchangeCodeForUserToken,
  exchangeForLongLivedUserToken,
  fetchInstagramAccountsOnly,
} from "@/lib/meta/oauth";
import { encryptToken } from "@/lib/crypto";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");

  const channelsUrl = new URL("/channels", request.url);

  if (error) {
    console.error("Instagram OAuth returned error:", error, errorDescription);
    channelsUrl.searchParams.set("error", `instagram_${error}`);
    return NextResponse.redirect(channelsUrl);
  }

  if (!code || !state) {
    channelsUrl.searchParams.set("error", "missing_code_or_state");
    return NextResponse.redirect(channelsUrl);
  }

  // Validate CSRF state from cookie
  const storedState = request.cookies.get("ig_oauth_state")?.value;
  if (!storedState || storedState !== state) {
    console.error("Instagram OAuth state mismatch. Expected:", storedState, "Received:", state);
    channelsUrl.searchParams.set("error", "csrf_state_mismatch");
    return NextResponse.redirect(channelsUrl);
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      channelsUrl.searchParams.set("error", "unauthenticated");
      return NextResponse.redirect(channelsUrl);
    }

    // Extract client origin
    const host =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      request.nextUrl.host;
    const isLocal = host.includes("localhost") || host.includes("127.0.0.1");
    const origin = isLocal ? `http://${host}` : `https://${host}`;

    const creds = getInstagramCredentials();
    const redirectUri = getInstagramRedirectUri(origin);

    // 1. Exchange authorization code for short-lived user token
    const shortLived = await exchangeCodeForUserToken(code, redirectUri, creds);

    // 2. Exchange for 60-day long-lived user token
    const longLived = await exchangeForLongLivedUserToken(shortLived.access_token, creds);

    // 3. Discover only verified Instagram Professional / Creator accounts
    let instagramAccounts = await fetchInstagramAccountsOnly(longLived.access_token, creds);
    let tokenToPersist = longLived.access_token;

    // Fallback: Try with short-lived token if long-lived exchange altered scopes
    if (instagramAccounts.length === 0) {
      console.log("Trying discovery with short-lived token fallback...");
      const shortAccounts = await fetchInstagramAccountsOnly(shortLived.access_token, creds);
      if (shortAccounts.length > 0) {
        instagramAccounts = shortAccounts;
        tokenToPersist = shortLived.access_token;
      }
    }

    if (instagramAccounts.length === 0) {
      console.error(
        "[Instagram OAuth Callback] No Instagram accounts discovered after running all 8 tiers. Token:",
        tokenToPersist.substring(0, 10) + "..."
      );
      channelsUrl.searchParams.set(
        "error",
        "No Instagram account could be discovered for this token. Please ensure that when the Meta dialog opens, you open the Instagram account dropdown and select your Instagram Creator/Business account."
      );
      return NextResponse.redirect(channelsUrl);
    }

    const encryptedUserToken = encryptToken(tokenToPersist);

    // 4. Upsert discovered Instagram accounts into social_accounts
    for (const ig of instagramAccounts) {
      const encryptedIgToken = encryptToken(ig.accessToken);

      const { error: upsertErr } = await supabase
        .from("social_accounts")
        .upsert(
          {
            user_id: user.id,
            platform: "instagram",
            platform_account_id: ig.id,
            account_name: `@${ig.username}`,
            account_avatar_url: ig.avatarUrl,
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
      }
    }

    // Success redirect
    channelsUrl.searchParams.set("status", "instagram_connected");
    channelsUrl.searchParams.set("connected_instagram", String(instagramAccounts.length));

    const response = NextResponse.redirect(channelsUrl);

    // Clear state cookie
    response.cookies.set("ig_oauth_state", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("Error completing Instagram OAuth callback:", err);
    channelsUrl.searchParams.set(
      "error",
      err?.message || "instagram_oauth_callback_failed"
    );
    return NextResponse.redirect(channelsUrl);
  }
}
