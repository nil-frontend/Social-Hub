import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getMetaAuthUrl } from "@/lib/meta/oauth";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { attachOAuthStateCookie, generateOAuthState } from "@/lib/security/oauth-state";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const origin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      const loginUrl = new URL("/login", origin);
      loginUrl.searchParams.set("redirectTo", "/channels");
      return NextResponse.redirect(loginUrl);
    }

    const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CONNECT, `user:${user.id}:meta`);
    if (!rl.allowed) {
      const channelsUrl = new URL("/channels", origin);
      channelsUrl.searchParams.set("error", "Too many channel connection attempts. Please wait a moment.");
      return NextResponse.redirect(channelsUrl);
    }

    const state = generateOAuthState();
    const authUrl = getMetaAuthUrl(state, origin);
    const response = NextResponse.redirect(authUrl);
    attachOAuthStateCookie(response, "meta_oauth_state", state);
    return response;
  } catch (error: any) {
    console.error("Error starting Meta OAuth connect:", error);
    const channelsUrl = new URL("/channels", origin);
    channelsUrl.searchParams.set("error", encodeURIComponent(error?.message || "meta_oauth_init_failed"));
    return NextResponse.redirect(channelsUrl);
  }
}
