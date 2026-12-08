"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { verifyGeminiApiKey } from "@/lib/ai/gemini-client";
import { encryptGeminiApiKey } from "@/lib/ai/user-api-key";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
  parseBody,
  updateDisplayNameSchema,
  updatePasswordSchema,
  saveGeminiKeySchema,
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

  const rl = await checkRateLimit(RATE_LIMITS.AUTH_RESET_EMAIL, `user:${user.id}`);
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
    redirectTo: `${origin}/auth/callback?next=/settings`,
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
