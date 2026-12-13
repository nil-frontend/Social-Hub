import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import {
  resolveTrustedRequestOrigin,
  sanitizeInternalRedirectPath,
} from "@/lib/security/url-safety";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";
import { getUserAccessState } from "@/lib/security/access-control";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import {
  attachOAuthStateCookie,
  clearOAuthStateCookie,
  createPasswordRecoveryProof,
  DPDP_CONSENT_COOKIE_NAME,
  PASSWORD_RECOVERY_COOKIE_NAME,
  verifyDpdpConsentToken,
} from "@/lib/security/oauth-state";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "recovery",
  "signup",
  "invite",
  "magiclink",
  "email_change",
  "email",
]);

function jwtHasRecoveryAmr(accessToken?: string): boolean {
  if (!accessToken) return false;
  try {
    const parts = accessToken.split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return Array.isArray(payload?.amr) && payload.amr.some((a: any) => a?.method === "recovery");
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams, origin: requestOrigin } = new URL(request.url);
  const trustedOrigin = resolveTrustedRequestOrigin(request.headers, requestOrigin);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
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
    const modeQuery = next.startsWith("/reset-password") ? "mode=forgot&" : "";
    const safeMessage = next.startsWith("/reset-password")
      ? "Your password reset link is invalid or expired. Please request a new reset email."
      : "Authentication could not be completed. Please try again.";
    return NextResponse.redirect(
      `${trustedOrigin}/login?${modeQuery}error=${encodeURIComponent(safeMessage)}`
    );
  }

  const supabase = await createClient();
  let exchangedUser: any = null;
  let exchangedSession: any = null;
  let isRecoveryFlow = false;

  if (tokenHash && otpType) {
    if (!ALLOWED_OTP_TYPES.has(otpType as EmailOtpType)) {
      return NextResponse.redirect(
        `${trustedOrigin}/login?error=${encodeURIComponent("Invalid verification link type.")}`
      );
    }
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType as EmailOtpType,
    });
    if (error) {
      console.error("Auth callback verifyOtp error:", error);
      const modeQuery = otpType === "recovery" ? "mode=forgot&" : "";
      const safeOtpError =
        otpType === "recovery"
          ? "Your password reset link is invalid or has expired. Please request a new link."
          : "Email verification failed or link expired. Please request a new link.";
      return NextResponse.redirect(
        `${trustedOrigin}/login?${modeQuery}error=${encodeURIComponent(safeOtpError)}`
      );
    }
    exchangedUser = data.user;
    exchangedSession = data.session;
    isRecoveryFlow = otpType === "recovery";
  } else if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("Auth callback exchangeCodeForSession error:", error);
      const isRecoveryPath = next.startsWith("/reset-password");
      const isPkceMismatch = /code verifier|pkce/i.test(error.message || "");
      const friendlyMessage =
        isRecoveryPath && isPkceMismatch
          ? "Could not verify your password reset link in this browser. Request a new link and open it in the same browser."
          : "Authentication code exchange failed. Please try signing in again.";
      const modeQuery = isRecoveryPath ? "mode=forgot&" : "";
      return NextResponse.redirect(
        `${trustedOrigin}/login?${modeQuery}error=${encodeURIComponent(friendlyMessage)}`
      );
    }
    exchangedUser = data.user;
    exchangedSession = data.session;
    isRecoveryFlow = jwtHasRecoveryAmr(exchangedSession?.access_token);
  } else {
    // Return the user to login with fallback error
    return NextResponse.redirect(
      `${trustedOrigin}/login?error=Authentication%20code%20exchange%20failed`
    );
  }

  // Persist DPDP 18+ consent timestamp if confirmed during OAuth signup
  const consentTimestamp = verifyDpdpConsentToken(
    request.cookies.get(DPDP_CONSENT_COOKIE_NAME)?.value
  );
  if (exchangedUser?.id && consentTimestamp) {
    const admin = createAdminClient();
    await admin
      .from("profiles")
      .update({
        dpdp_consent_at: consentTimestamp,
        dpdp_consent_version: LEGAL_ENTITY.dpdpConsentVersion,
      })
      .eq("id", exchangedUser.id)
      .is("dpdp_consent_at", null);
  }

  const { accessState } = await getUserAccessState({
    supabase,
    user: exchangedUser,
  });

  if (isRecoveryFlow && exchangedUser?.id) {
    if (accessState?.reason === "suspended" || accessState?.reason === "rejected") {
      const blockedRes = NextResponse.redirect(`${trustedOrigin}/account-status`);
      clearOAuthStateCookie(blockedRes, PASSWORD_RECOVERY_COOKIE_NAME);
      clearOAuthStateCookie(blockedRes, DPDP_CONSENT_COOKIE_NAME);
      return blockedRes;
    }

    const recoveryRes = NextResponse.redirect(`${trustedOrigin}/reset-password`);
    attachOAuthStateCookie(
      recoveryRes,
      PASSWORD_RECOVERY_COOKIE_NAME,
      createPasswordRecoveryProof(exchangedUser.id)
    );
    clearOAuthStateCookie(recoveryRes, DPDP_CONSENT_COOKIE_NAME);
    return recoveryRes;
  }

  if (!accessState?.allowed) {
    const statusRes = NextResponse.redirect(`${trustedOrigin}/account-status`);
    clearOAuthStateCookie(statusRes, PASSWORD_RECOVERY_COOKIE_NAME);
    clearOAuthStateCookie(statusRes, DPDP_CONSENT_COOKIE_NAME);
    return statusRes;
  }

  const safeNext =
    next.startsWith("/admin") && !accessState.isAdmin ? "/dashboard" : next;
  const successRes = NextResponse.redirect(`${trustedOrigin}${safeNext}`);
  clearOAuthStateCookie(successRes, PASSWORD_RECOVERY_COOKIE_NAME);
  clearOAuthStateCookie(successRes, DPDP_CONSENT_COOKIE_NAME);
  return successRes;
}
