import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGoogleAuthUrl } from "@/lib/youtube/oauth";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { attachOAuthStateCookie, generateOAuthState } from "@/lib/security/oauth-state";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";

export async function GET(request: NextRequest) {
  const origin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);

  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      if (auth.status === 403) {
        return NextResponse.redirect(new URL("/account-status", origin));
      }
      const loginUrl = new URL("/login", origin);
      loginUrl.searchParams.set("redirectTo", "/channels");
      return NextResponse.redirect(loginUrl);
    }
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CONNECT, `user:${user.id}:youtube`);
    if (!rl.allowed) {
      const channelsUrl = new URL("/channels", origin);
      channelsUrl.searchParams.set("error", "Too many channel connection attempts. Please wait a moment.");
      return NextResponse.redirect(channelsUrl);
    }

    const state = generateOAuthState(user.id);
    const authUrl = getGoogleAuthUrl(state, origin);
    const response = NextResponse.redirect(authUrl);
    attachOAuthStateCookie(response, "youtube_oauth_state", state);
    return response;
  } catch (error: unknown) {
    console.error(
      "Error starting YouTube OAuth connect:",
      error instanceof Error ? error.message : "unknown"
    );
    const channelsUrl = new URL("/channels", origin);
    channelsUrl.searchParams.set("error", "oauth_init_failed");
    return NextResponse.redirect(channelsUrl);
  }
}
