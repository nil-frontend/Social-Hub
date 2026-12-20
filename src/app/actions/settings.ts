"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { verifyGeminiApiKey } from "@/lib/ai/gemini-client";
import { encryptGeminiApiKey } from "@/lib/ai/user-api-key";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { deleteUserStorageObjectsStrict } from "@/lib/storage/scheduled-cleanup";
import {
  DPDP_CONSENT_COOKIE_NAME,
  PASSWORD_RECOVERY_COOKIE_NAME,
} from "@/lib/security/oauth-state";
import {
  parseBody,
  updateDisplayNameSchema,
  updatePasswordSchema,
  saveGeminiKeySchema,
  deleteAccountSchema,
  matchesConfirmationEmail,
} from "@/lib/validation/schemas";

export interface UserSettingsData {
  email: string;
  displayName: string;
  hasEmailIdentity: boolean;
  hasGoogleIdentity: boolean;
  geminiKeyHint: string | null;
  geminiKeyUpdatedAt: string | null;
  hasEnvFallback: boolean;
}

export async function getUserSettingsData(): Promise<UserSettingsData | null> {
  const auth = await requireApprovedUser();
  if (!auth.ok) return null;
  const { user } = auth;

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, gemini_api_key_hint, gemini_api_key_updated_at")
    .eq("id", user.id)
    .single();

  const identities = user.identities || [];
  const hasEmailIdentity = identities.some((i) => i.provider === "email");
  const hasGoogleIdentity = identities.some((i) => i.provider === "google");

  const displayName =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    "Creator";

  const envKey = process.env.GEMINI_API_KEY?.trim();
  const hasEnvFallback = Boolean(envKey && envKey !== "placeholder-gemini-api-key");

  return {
    email: user.email || "",
    displayName,
    hasEmailIdentity,
    hasGoogleIdentity,
    geminiKeyHint: profile?.gemini_api_key_hint || null,
    geminiKeyUpdatedAt: profile?.gemini_api_key_updated_at || null,
    hasEnvFallback,
  };
}

export async function updateDisplayNameAction(fullName: string): Promise<{
  success: boolean;
  displayName?: string;
  error?: string;
}> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }
  const { user } = auth;

  const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:name`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many profile updates. Please wait ${rl.retryAfterSeconds}s.`,
    };
  }

  const parsed = parseBody(updateDisplayNameSchema, { fullName });
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const cleanName = parsed.data.fullName;
  const supabase = await createClient();

  const { error: authError } = await supabase.auth.updateUser({
    data: { full_name: cleanName },
  });

  if (authError) {
    return { success: false, error: authError.message };
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .update({
      full_name: cleanName,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id);

  if (profileError) {
    return { success: false, error: profileError.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  return { success: true, displayName: cleanName };
}

export async function updatePasswordAction(input: {
  currentPassword?: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }
  const { user } = auth;
  const userEmail = user.email;
  if (!userEmail) {
    return { success: false, error: "Unauthorized. Please sign in." };
  }

  const rl = await checkRateLimit(RATE_LIMITS.PASSWORD_UPDATE, `user:${user.id}`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many password attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
    };
  }

  const parsed = parseBody(updatePasswordSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const supabase = await createClient();
  const hasEmailIdentity = (user.identities || []).some((i) => i.provider === "email");

  // Verify current password when the account already uses email/password auth
  if (hasEmailIdentity) {
    if (!parsed.data.currentPassword) {
      return {
        success: false,
        error: "Enter your current password (or click Send Reset Email if forgotten).",
      };
    }

    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: userEmail,
      password: parsed.data.currentPassword,
    });

    if (verifyErr) {
      return { success: false, error: "Current password is incorrect." };
    }
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (updateErr) {
    return { success: false, error: updateErr.message };
  }

  // Revoke other active sessions/refresh tokens after password update
  await supabase.auth.signOut({ scope: "others" }).catch((err) => {
    console.warn("[Settings] Failed revoking sibling sessions on password update:", err);
  });

  return { success: true };
}

export async function sendPasswordResetEmailAction(): Promise<{
  success: boolean;
  error?: string;
}> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }
  const { user } = auth;
  const userEmail = user.email;
  if (!userEmail) {
    return {
      success: false,
      error: "No email address associated with this account.",
    };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.AUTH_RESET_EMAIL,
    `email:${userEmail.toLowerCase()}`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before requesting another password reset email.`,
    };
  }

  const headersList = await headers();
  const origin = resolveTrustedRequestOrigin(headersList);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(userEmail, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function saveAndVerifyGeminiKeyAction(rawKey: string): Promise<{
  success: boolean;
  hint?: string;
  model?: string;
  updatedAt?: string;
  error?: string;
}> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }
  const { user } = auth;

  const rl = await checkRateLimit(RATE_LIMITS.AI_KEY_VERIFY, `user:${user.id}`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many key verification attempts. Please retry in ${rl.retryAfterSeconds}s.`,
    };
  }

  const parsed = parseBody(saveGeminiKeySchema, { apiKey: rawKey });
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const verification = await verifyGeminiApiKey(parsed.data.apiKey);
  if (!verification.valid) {
    return {
      success: false,
      error: verification.error || "Gemini API key verification failed.",
    };
  }

  const { encrypted, hint } = encryptGeminiApiKey(parsed.data.apiKey);
  const now = new Date().toISOString();

  // Encrypted key column writes require service role after column privilege revocation.
  const admin = createAdminClient();
  const { error: updateErr } = await admin
    .from("profiles")
    .update({
      gemini_api_key_encrypted: encrypted,
      gemini_api_key_hint: hint,
      gemini_api_key_updated_at: now,
      updated_at: now,
    })
    .eq("id", user.id);

  if (updateErr) {
    return { success: false, error: updateErr.message };
  }

  revalidatePath("/settings");
  revalidatePath("/upload");

  return {
    success: true,
    hint,
    model: verification.model,
    updatedAt: now,
  };
}

export async function removeGeminiKeyAction(): Promise<{
  success: boolean;
  error?: string;
}> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }
  const { user } = auth;

  const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:key_remove`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many requests. Please wait ${rl.retryAfterSeconds}s.`,
    };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({
      gemini_api_key_encrypted: null,
      gemini_api_key_hint: null,
      gemini_api_key_updated_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  revalidatePath("/upload");
  return { success: true };
}

/**
 * Permanently deletes the authenticated user's scheduled storage files, workspace records,
 * and Supabase Auth user after verifying case-insensitive email confirmation.
 */
export async function deleteOwnAccountAction(confirmationEmail: string): Promise<{
  success: boolean;
  error?: string;
}> {
  // Allow any authenticated user (including pending, unverified, expired, suspended,
  // or rejected accounts) to exercise self-serve DPDP erasure.
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Unauthorized. Please sign in." };
  }

  const rl = await checkRateLimit(RATE_LIMITS.ACCOUNT_DELETE, `user:${user.id}`);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many deletion attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
    };
  }

  const parsed = parseBody(deleteAccountSchema, { confirmationEmail });
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  if (!user.email || !matchesConfirmationEmail(parsed.data.confirmationEmail, user.email)) {
    return {
      success: false,
      error: "Entered email does not match your signed-in account email.",
    };
  }

  const admin = createAdminClient();

  // Protect against locking out the sole remaining workspace administrator
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role === "admin") {
    const { count: otherAdminCount, error: adminCheckErr } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin")
      .neq("id", user.id);

    if (adminCheckErr) {
      return {
        success: false,
        error: "Unable to verify administrator status before deletion.",
      };
    }

    if (!otherAdminCount || otherAdminCount < 1) {
      return {
        success: false,
        error:
          "You are the sole workspace admin. Assign another admin before deleting this account.",
      };
    }
  }

  // Fail-closed recursive & paginated cleanup of user-owned media in `scheduled-videos`
  const storageRes = await deleteUserStorageObjectsStrict(
    admin,
    "scheduled-videos",
    user.id
  );
  if (!storageRes.ok) {
    console.error("[Account Deletion] Storage erasure failed:", storageRes.error);
    return {
      success: false,
      error: "Unable to erase scheduled media files cleanly. Please retry in a moment.",
    };
  }

  // Scrub rate-limit buckets holding the user's email/ID and anonymize audit details
  const escapeLike = (val: string) => val.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const normalizedEmail = user.email.trim().toLowerCase();
  const escapedEmail = escapeLike(normalizedEmail);
  const escapedUserId = escapeLike(user.id);

  const cleanupErrors = await Promise.all([
    admin
      .from("rate_limit_buckets")
      .delete()
      .eq("bucket_key", `auth:signin_email:email:${normalizedEmail}`)
      .then((r) => r.error),
    admin
      .from("rate_limit_buckets")
      .delete()
      .eq("bucket_key", `auth:reset:email:${normalizedEmail}`)
      .then((r) => r.error),
    admin
      .from("rate_limit_buckets")
      .delete()
      .like("bucket_key", `auth:signin:ip:%:${escapedEmail}`)
      .then((r) => r.error),
    admin
      .from("rate_limit_buckets")
      .delete()
      .like("bucket_key", `%:user:${escapedUserId}%`)
      .then((r) => r.error),
    admin
      .from("rate_limit_buckets")
      .delete()
      .like("bucket_key", `auth:pw_recovery_used:${escapedUserId}:%`)
      .then((r) => r.error),
    admin
      .from("admin_audit_logs")
      .update({ details: { erased_by_user: true } })
      .eq("target_user_id", user.id)
      .then((r) => r.error),
    admin
      .from("mcp_audit_logs")
      .update({ details: { erased_by_user: true } })
      .eq("user_id", user.id)
      .then((r) => r.error),
  ]);

  if (cleanupErrors.some(Boolean)) {
    console.warn("[Account Deletion] Auxiliary metadata cleanup warning:", cleanupErrors);
  }

  const { error: deleteErr } = await admin.auth.admin.deleteUser(user.id);
  if (deleteErr) {
    console.error("[Account Deletion] auth.admin.deleteUser failed:", deleteErr);
    return {
      success: false,
      error: "Failed to delete user account. Please contact support if this persists.",
    };
  }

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
  await supabase.auth.signOut().catch(() => {});
  revalidatePath("/", "layout");

  return { success: true };
}
