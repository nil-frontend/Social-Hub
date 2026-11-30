import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { 
  getMetaRedirectUri, 
  exchangeCodeForUserToken, 
  exchangeForLongLivedUserToken, 
  fetchFacebookPagesAndInstagram 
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
    console.error("Meta OAuth returned error:", error, errorDescription);
    channelsUrl.searchParams.set("error", `meta_${error}`);
    return NextResponse.redirect(channelsUrl);
  }

  if (!code || !state) {
    channelsUrl.searchParams.set("error", "missing_code_or_state");
    return NextResponse.redirect(channelsUrl);
  }

  // Validate CSRF state from cookie
  const storedState = request.cookies.get("meta_oauth_state")?.value;
  if (!storedState || storedState !== state) {
    console.error("Meta OAuth state mismatch. Expected:", storedState, "Received:", state);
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

    // 1. Exchange authorization code for short-lived user token
    const redirectUri = getMetaRedirectUri(origin);
    const shortLived = await exchangeCodeForUserToken(code, redirectUri);

    // 2. Exchange for 60-day long-lived user token
    const longLived = await exchangeForLongLivedUserToken(shortLived.access_token);

    // 3. Discover all Facebook Pages and linked Instagram accounts
    const { pages, instagramAccounts } = await fetchFacebookPagesAndInstagram(longLived.access_token);

    if (pages.length === 0 && instagramAccounts.length === 0) {
      channelsUrl.searchParams.set("error", "no_pages_or_instagram_found");
      return NextResponse.redirect(channelsUrl);
    }

    const encryptedUserToken = encryptToken(longLived.access_token);

    // 4. Upsert discovered Facebook Pages into social_accounts
    for (const page of pages) {
      const encryptedPageToken = encryptToken(page.accessToken);

      const { error: upsertErr } = await supabase
        .from("social_accounts")
        .upsert(
          {
            user_id: user.id,
            platform: "facebook",
            platform_account_id: page.id,
            account_name: page.name,
            account_avatar_url: page.avatarUrl,
            encrypted_access_token: encryptedPageToken,
            encrypted_refresh_token: encryptedUserToken,
            token_expires_at: null, // Page tokens from long-lived user tokens never expire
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
      }
    }

    // 5. Upsert discovered Instagram Business/Creator accounts into social_accounts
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
    channelsUrl.searchParams.set("status", "meta_connected");
    channelsUrl.searchParams.set("connected_pages", String(pages.length));
    channelsUrl.searchParams.set("connected_instagram", String(instagramAccounts.length));

    const response = NextResponse.redirect(channelsUrl);

    // Clear OAuth state cookie
    response.cookies.delete("meta_oauth_state");

    return response;
  } catch (err: any) {
    console.error("Meta OAuth callback exception:", err);
    channelsUrl.searchParams.set("error", encodeURIComponent(err?.message || "meta_callback_failed"));
    return NextResponse.redirect(channelsUrl);
  }
}
