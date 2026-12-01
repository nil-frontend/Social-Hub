import { createClient } from "@/lib/supabase/server";
import { decryptToken, encryptToken } from "@/lib/crypto";

export function maskGeminiApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 3)}••••`;
  }
  return `${trimmed.slice(0, 6)}••••••••${trimmed.slice(-4)}`;
}

/**
 * Resolves the Gemini API key for an authenticated user:
 * 1. User's encrypted personal key from `profiles` (if saved)
 * 2. Fallback to environment `GEMINI_API_KEY` (ignoring placeholder string)
 */
export async function resolveUserGeminiApiKey(userId: string): Promise<string | undefined> {
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("profiles")
      .select("gemini_api_key_encrypted")
      .eq("id", userId)
      .single();

    if (data?.gemini_api_key_encrypted) {
      const decrypted = decryptToken(data.gemini_api_key_encrypted);
      if (decrypted?.trim()) {
        return decrypted.trim();
      }
    }
  } catch (err) {
    console.warn("Could not read user personal Gemini API key, checking env fallback:", err);
  }

  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey !== "placeholder-gemini-api-key") {
    return envKey;
  }

  return undefined;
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
