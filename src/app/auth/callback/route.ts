import { createClient } from "@/lib/supabase/server";
import { NextResponse, type NextRequest } from "next/server";
import {
  resolveTrustedRequestOrigin,
  sanitizeInternalRedirectPath,
} from "@/lib/security/url-safety";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const { searchParams, origin: requestOrigin } = new URL(request.url);
  const trustedOrigin = resolveTrustedRequestOrigin(request.headers, requestOrigin);
  const code = searchParams.get("code");
  const next = sanitizeInternalRedirectPath(searchParams.get("next"), "/dashboard");
  const errorParam = searchParams.get("error");
  const errorDescription =
    searchParams.get("error_description") || errorParam;

  const ip = getClientIpFromHeaders(request.headers);
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CALLBACK, `auth_cb:${ip}`);
  if (!rl.allowed) {
    return NextResponse.redirect(
      `${trustedOrigin}/login?error=${encodeURIComponent("Too many authentication attempts. Please try again shortly.")}`
    );
  }

  if (errorDescription) {
    console.error("Supabase Auth callback error:", errorDescription);
    return NextResponse.redirect(
      `${trustedOrigin}/login?error=${encodeURIComponent(errorDescription)}`
    );
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${trustedOrigin}${next}`);
    } else {
      console.error("Auth callback exchangeCodeForSession error:", error);
      return NextResponse.redirect(
        `${trustedOrigin}/login?error=${encodeURIComponent(error.message)}`
      );
    }
  }

  // Return the user to login with fallback error
  return NextResponse.redirect(
    `${trustedOrigin}/login?error=Authentication%20code%20exchange%20failed`
  );
}
