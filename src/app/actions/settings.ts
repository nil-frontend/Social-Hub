"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { verifyGeminiApiKey } from "@/lib/ai/gemini-client";
import { encryptGeminiApiKey } from "@/lib/ai/user-api-key";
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
  const user = await getCurrentUser();
  if (!user) return null;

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
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Unauthorized. Please sign in." };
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
  const user = await getCurrentUser();
  if (!user || !user.email) {
    return { success: false, error: "Unauthorized. Please sign in." };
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
      email: user.email,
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
  const user = await getCurrentUser();
  if (!user || !user.email) {
    return { success: false, error: "No email address associated with this account." };
  }

  const headersList = await headers();
  const host = headersList.get("host") || "localhost:3000";
  const protocol =
    headersList.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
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
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Unauthorized. Please sign in." };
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

  const supabase = await createClient();
  const { error: updateErr } = await supabase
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
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Unauthorized. Please sign in." };
  }

  const supabase = await createClient();
  const { error } = await supabase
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
