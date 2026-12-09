import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken, encryptToken } from "@/lib/crypto";

export function maskGeminiApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 3)}••••`;
  }
  return `${trimmed.slice(0, 6)}••••••••${trimmed.slice(-4)}`;
}

export type GeminiKeySource = "user" | "app_env" | "none";

export interface ResolvedGeminiKey {
  apiKey: string | undefined;
  source: GeminiKeySource;
}

/**
 * Resolves the Gemini API key and its origin ("user", "app_env", or "none") for an authenticated user.
 */
export async function resolveGeminiApiKeyWithSource(userId: string): Promise<ResolvedGeminiKey> {
  // profiles.gemini_api_key_encrypted is revoked from anon/authenticated;
  // server-side resolution queries strictly by verified userId via admin client.
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("gemini_api_key_encrypted")
    .eq("id", userId)
    .single();

  if (data?.gemini_api_key_encrypted) {
    let decrypted: string;
    try {
      decrypted = decryptToken(data.gemini_api_key_encrypted);
    } catch (err) {
      console.error("Failed to decrypt user personal Gemini API key:", err);
      throw new Error(
        "Your saved personal Gemini API key could not be decrypted. Please re-save it in Settings → AI Configuration."
      );
    }
    if (decrypted?.trim()) {
      return { apiKey: decrypted.trim(), source: "user" };
    }
  }

  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey !== "placeholder-gemini-api-key") {
    return { apiKey: envKey, source: "app_env" };
  }

  return { apiKey: undefined, source: "none" };
}

/**
 * Resolves the Gemini API key string for an authenticated user.
 */
export async function resolveUserGeminiApiKey(userId: string): Promise<string | undefined> {
  const resolved = await resolveGeminiApiKeyWithSource(userId);
  return resolved.apiKey;
}

export function encryptGeminiApiKey(rawKey: string): {
  encrypted: string;
  hint: string;
} {
  const clean = rawKey.trim();
  return {
    encrypted: encryptToken(clean),
    hint: maskGeminiApiKey(clean),
  };
}
