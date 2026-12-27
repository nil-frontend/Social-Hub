"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { hasSupabaseAuthCookie } from "@/lib/supabase/auth-cookies";
import {
  resolveTrustedRequestOrigin,
  sanitizeInternalRedirectPath,
} from "@/lib/security/url-safety";
import { checkRateLimit, getClientIpFromHeaders, RATE_LIMITS } from "@/lib/rate-limit";
import { getUserAccessState } from "@/lib/security/access-control";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import {
  createDpdpConsentToken,
  DPDP_CONSENT_COOKIE_NAME,
  extractPasswordRecoveryNonce,
  PASSWORD_RECOVERY_COOKIE_NAME,
  verifyPasswordRecoveryProof,
} from "@/lib/security/oauth-state";
import {
  forgotPasswordSchema,
  parseBody,
  signUpSchema,
  updatePasswordSchema,
} from "@/lib/validation/schemas";

export interface AuthState {
  error: string | null;
  success: string | null;
}

/**
 * Cached per-request user lookup. Deduplicates multiple getUser() calls
 * across GlobalNav, page components, and server actions within a single request.
 */
export const getCurrentUser = cache(async () => {
  try {
    const cookieStore = await cookies();
    if (!hasSupabaseAuthCookie(cookieStore.getAll())) {
      return null;
    }

    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
});

/**
 * Sign in an existing user with Email and Password.
 */
export async function signIn(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const email = (formData.get("email") as string)?.trim() || "";
  const password = (formData.get("password") as string) || "";
  const redirectTo = sanitizeInternalRedirectPath(formData.get("redirectTo") as string, "/dashboard");

  if (!email || !password) {
    return { error: "Please enter both email and password.", success: null };
  }

  const ip = getClientIpFromHeaders(await headers());
  const normalizedEmail = email.toLowerCase();
  const [ipLimit, emailLimit] = await Promise.all([
    checkRateLimit(RATE_LIMITS.AUTH_SIGN_IN, `ip:${ip}:${normalizedEmail}`),
    checkRateLimit(RATE_LIMITS.AUTH_SIGN_IN_EMAIL, `email:${normalizedEmail}`),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const waitSeconds = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    return {
      error: `Too many sign-in attempts. Please wait ${waitSeconds}s and try again.`,
      success: null,
    };
  }

  const supabase = await createClient();

  const { data: signInData, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { error: error.message, success: null };
  }

  const { accessState } = await getUserAccessState({
    supabase,
    user: signInData.user,
  });

  revalidatePath("/", "layout");
  if (!accessState?.allowed) {
    redirect("/account-status");
  }

  if (redirectTo.startsWith("/admin") && !accessState.isAdmin) {
    redirect("/dashboard");
  }
  redirect(redirectTo);
}

/**
 * Register a new user with Email and Password.
 */
export async function signUp(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const email = (formData.get("email") as string)?.trim() || "";
  const password = (formData.get("password") as string) || "";
  const fullName = (formData.get("fullName") as string)?.trim() || "";
  const rawConsent = formData.get("dpdpConsent");
  const dpdpConsent = rawConsent === "on" || rawConsent === "true";

  const parsed = parseBody(signUpSchema, {
    email,
    password,
    fullName,
    dpdpConsent,
  });
  if (!parsed.success) {
    return { error: parsed.error, success: null };
  }

  const ip = getClientIpFromHeaders(await headers());
  const rl = await checkRateLimit(RATE_LIMITS.AUTH_SIGN_UP, `ip:${ip}`);
  if (!rl.allowed) {
    return {
      error: `Too many sign-up attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
      success: null,
    };
  }

  const supabase = await createClient();
  const consentedAt = new Date().toISOString();

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName || null,
        dpdp_consent_at: consentedAt,
        dpdp_consent_version: LEGAL_ENTITY.dpdpConsentVersion,
      },
    },
  });

  if (error) {
    return { error: error.message, success: null };
  }

  // If email confirmation is required by Supabase project settings
  if (data?.user && !data.session) {
    return {
      error: null,
      success: "Account created! Please confirm your email via the link sent to your inbox, then sign in for admin approval.",
    };
  }

  const { accessState } = await getUserAccessState({
    supabase,
    user: data.user,
  });

  revalidatePath("/", "layout");
  if (!accessState?.allowed) {
    redirect("/account-status");
  }
  redirect("/dashboard");
}

/**
 * Initiates Google OAuth sign in flow via Server Action.
 */
export async function signInWithGoogle(
  redirectTo: string = "/dashboard",
  options?: { dpdpConsent?: boolean; mode?: "signin" | "signup" }
) {
  const safeRedirectTo = sanitizeInternalRedirectPath(redirectTo, "/dashboard");
  const mode = options?.mode === "signup" ? "signup" : "signin";
  const dpdpConsent = Boolean(options?.dpdpConsent);

  if (mode === "signup" && !dpdpConsent) {
    return {
      error:
        "Please confirm you are 18+ and consent to the DPDP Privacy Notice & Terms before signing up with Google.",
    };
  }

  const headersList = await headers();
  const ip = getClientIpFromHeaders(headersList);
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CONNECT, `ip:${ip}:google`);
  if (!rl.allowed) {
    return { error: `Too many sign-in attempts. Please retry in ${rl.retryAfterSeconds}s.` };
  }

  if (dpdpConsent) {
    const cookieStore = await cookies();
    cookieStore.set(DPDP_CONSENT_COOKIE_NAME, createDpdpConsentToken(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    });
  }

  const supabase = await createClient();
  const origin = resolveTrustedRequestOrigin(headersList);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeRedirectTo)}`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  if (data?.url) {
    redirect(data.url);
  }

  return { error: "Failed to initialize Google authentication URL." };
}

/**
 * Records explicit DPDP Act 2023 (18+) consent for an authenticated user whose
 * profile lacks a persisted consent timestamp (e.g., first-time OAuth signup).
 */
export async function confirmDpdpConsentAction(): Promise<{
  success: boolean;
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Your session has expired. Please sign in again." };
  }

  const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `dpdp_consent:${user.id}`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before trying again.`,
    };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({
      dpdp_consent_at: new Date().toISOString(),
      dpdp_consent_version: LEGAL_ENTITY.dpdpConsentVersion,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id)
    .is("dpdp_consent_at", null);

  if (error) {
    console.error("[Auth] Failed recording DPDP consent:", error.message);
    return {
      success: false,
      error: "Could not save your consent right now. Please try again.",
    };
  }

  revalidatePath("/account-status");
  return { success: true };
}

/**
 * Sends a password reset email without confirming whether an account exists.
 */
export async function requestPasswordReset(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const rawEmail = (formData.get("email") as string) || "";
  const parsed = parseBody(forgotPasswordSchema, { email: rawEmail });
  if (!parsed.success) {
    return { error: parsed.error, success: null };
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const headersList = await headers();
  const ip = getClientIpFromHeaders(headersList);

  const [ipLimit, emailLimit] = await Promise.all([
    checkRateLimit(RATE_LIMITS.AUTH_SIGN_UP, `ip:${ip}:pw_reset`),
    checkRateLimit(RATE_LIMITS.AUTH_RESET_EMAIL, `email:${normalizedEmail}`),
  ]);

  if (!ipLimit.allowed || !emailLimit.allowed) {
    const waitSeconds = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    return {
      error: `Too many reset requests. Please wait ${waitSeconds}s and try again.`,
      success: null,
    };
  }

  const origin = resolveTrustedRequestOrigin(headersList);
  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  if (error) {
    console.warn("[Auth] resetPasswordForEmail error:", error.message);
    if (
      error.status === 429 ||
      /rate|security purposes|too many/i.test(error.message || "")
    ) {
      return {
        error: "Too many reset emails requested. Please wait a minute and try again.",
        success: null,
      };
    }
  }

  return {
    error: null,
    success:
      "If an account exists for that email address, a password reset link has been sent. Check your inbox (and spam) and open the link in this same browser.",
  };
}

/**
 * Completes password reset using the verified recovery session & short-lived HMAC proof cookie.
 */
export async function completePasswordReset(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const newPassword = (formData.get("newPassword") as string) || "";
  const confirmPassword = (formData.get("confirmPassword") as string) || "";

  const parsed = parseBody(updatePasswordSchema, {
    currentPassword: "",
    newPassword,
    confirmPassword,
  });
  if (!parsed.success) {
    return { error: parsed.error, success: null };
  }

  const cookieStore = await cookies();
  const recoveryCookie = cookieStore.get(PASSWORD_RECOVERY_COOKIE_NAME)?.value;
  const supabase = await createClient();
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user || !verifyPasswordRecoveryProof(recoveryCookie, user.id)) {
    return {
      error:
        "Your password reset verification is missing or expired. Please request a new reset email.",
      success: null,
    };
  }

  const rl = await checkRateLimit(RATE_LIMITS.PASSWORD_UPDATE, `user:${user.id}`);
  if (!rl.allowed) {
    return {
      error: `Too many password update attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
      success: null,
    };
  }

  // Enforce single-use semantics for the recovery proof cookie nonce
  const recoveryNonce = extractPasswordRecoveryNonce(recoveryCookie);
  if (!recoveryNonce) {
    return {
      error:
        "Your password reset verification is invalid or expired. Please request a new reset email.",
      success: null,
    };
  }

  const { accessState } = await getUserAccessState({ supabase, user });
  if (accessState?.reason === "suspended" || accessState?.reason === "rejected") {
    cookieStore.set(PASSWORD_RECOVERY_COOKIE_NAME, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    redirect("/account-status");
  }

  const recoveryBucketId = `${user.id}:${recoveryNonce}`;
  const replayGuard = await checkRateLimit(
    { scope: "auth:pw_recovery_used", maxRequests: 1, windowSeconds: 600, failClosed: true },
    recoveryBucketId
  );
  if (!replayGuard.allowed) {
    cookieStore.set(PASSWORD_RECOVERY_COOKIE_NAME, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    return {
      error:
        "This password reset session has already been used. Please request a new reset email if needed.",
      success: null,
    };
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (updateErr) {
    // Allow retry with the same valid recovery cookie if Supabase rejected the password
    // (e.g., same-password or weak-password policy) rather than burning the nonce prematurely.
    try {
      const admin = createAdminClient();
      await admin
        .from("rate_limit_buckets")
        .delete()
        .eq("bucket_key", `auth:pw_recovery_used:${recoveryBucketId.slice(0, 128)}`);
    } catch {
      // Ignore rollback cleanup errors
    }
    return { error: updateErr.message, success: null };
  }

  // Revoke all sibling active sessions/refresh tokens after credential reset
  await supabase.auth.signOut({ scope: "others" }).catch((err) => {
    console.warn("[Auth] Failed revoking sibling sessions on reset:", err);
  });

  cookieStore.set(PASSWORD_RECOVERY_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });

  revalidatePath("/", "layout");
  if (!accessState?.allowed) {
    redirect("/account-status");
  }
  redirect("/dashboard");
}

/**
 * Sign out the current user session.
 */
export async function signOut() {
  const cookieStore = await cookies();
  cookieStore.set(PASSWORD_RECOVERY_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  cookieStore.set(DPDP_CONSENT_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}
