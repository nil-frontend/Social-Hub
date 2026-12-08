"use server";

import { createClient } from "@/lib/supabase/server";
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

  if (!email || !password) {
    return { error: "Please enter both email and password.", success: null };
  }

  if (password.length < 6) {
    return { error: "Password must be at least 6 characters.", success: null };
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

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName || null,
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
export async function signInWithGoogle(redirectTo: string = "/dashboard") {
  const safeRedirectTo = sanitizeInternalRedirectPath(redirectTo, "/dashboard");
  const headersList = await headers();
  const ip = getClientIpFromHeaders(headersList);
  const rl = await checkRateLimit(RATE_LIMITS.OAUTH_CONNECT, `ip:${ip}:google`);
  if (!rl.allowed) {
    return { error: `Too many sign-in attempts. Please retry in ${rl.retryAfterSeconds}s.` };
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
 * Sign out the current user session.
 */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}
