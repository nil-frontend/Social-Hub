import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken } from "@/lib/crypto";
import type { Platform, SocialAccount } from "@/types/database";

export interface ValidMetaTokenResult {
  accessToken: string;
  account: SocialAccount;
}

/**
 * Retrieves a social account record belonging to the verified user and decrypts its Meta token.
 * Uses service role internally because token columns are revoked from client roles,
 * while strictly enforcing user_id (and optional platform) ownership.
 */
export async function getValidMetaToken(
  socialAccountId: string,
  expectedPlatform?: Extract<Platform, "facebook" | "instagram">,
  expectedUserId?: string
): Promise<ValidMetaTokenResult> {
  let userId = expectedUserId;

  if (!userId) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      throw new Error("Unauthorized: sign in required to access social account credentials.");
    }
    userId = user.id;
  }

  const admin = createAdminClient();
  const { data: account, error } = await admin
    .from("social_accounts")
    .select("*")
    .eq("id", socialAccountId)
    .eq("user_id", userId)
    .single();

  if (error || !account) {
    throw new Error("Social account not found or access denied.");
  }

  if (!account.is_active) {
    throw new Error(
      `Account "${account.account_name}" is currently paused. Please activate it first.`
    );
  }

  if (expectedPlatform && account.platform !== expectedPlatform) {
    throw new Error(`Expected a ${expectedPlatform} account, got "${account.platform}".`);
  }

  if (account.platform !== "facebook" && account.platform !== "instagram") {
    throw new Error(`Invalid platform "${account.platform}" for Meta token manager.`);
  }

  if (!account.encrypted_access_token) {
    throw new Error(
      `Missing encrypted access token for account "${account.account_name}". Please reconnect.`
    );
  }

  const accessToken = decryptToken(account.encrypted_access_token);

  return {
    accessToken,
    account: account as SocialAccount,
  };
}

/**
 * Admin-context Meta token loader for background workers (no user session cookies).
 */
export async function getMetaTokenAdmin(
  socialAccountId: string,
  expectedUserId?: string
): Promise<ValidMetaTokenResult> {
  const admin = createAdminClient();

  let query = admin
    .from("social_accounts")
    .select("*")
    .eq("id", socialAccountId);

  if (expectedUserId) {
    query = query.eq("user_id", expectedUserId);
  }

  const { data: account, error } = await query.single();

  if (error || !account) {
    throw new Error("Social account not found or ownership mismatch.");
  }

  if (account.platform !== "facebook" && account.platform !== "instagram") {
    throw new Error(`Invalid platform "${account.platform}" for Meta worker.`);
  }

  if (!account.is_active) {
    throw new Error(`Account "${account.account_name}" is inactive. Please reconnect.`);
  }

  if (!account.encrypted_access_token) {
    throw new Error(`Missing encrypted access token for "${account.account_name}".`);
  }

  return {
    accessToken: decryptToken(account.encrypted_access_token),
    account: account as SocialAccount,
  };
}

/**
 * Parses and maps Meta Graph API error responses into actionable user-friendly messages.
 */
export function formatMetaApiError(errResponse: any, fallbackMessage: string): string {
  const metaError = errResponse?.error;
  if (!metaError) return fallbackMessage;

  const code = metaError.code;
  const subcode = metaError.error_subcode;
  const rawMsg = metaError.message || fallbackMessage;

  if (code === 190) {
    if (subcode === 463 || subcode === 467) {
      return "Meta access token has expired or been revoked. Please reconnect your account in Channels.";
    }
    return `Meta authentication error: ${rawMsg}. Please reconnect your account.`;
  }

  if (code === 368 || code === 4 || code === 17) {
    return "Meta rate limit reached. Please wait a few minutes before publishing again.";
  }

  if (code === 200 || code === 10) {
    return `Permission error: ${rawMsg}. Ensure your Meta user has permissions to publish on this Page.`;
  }

  return rawMsg;
}

/**
 * Automatically marks a Meta social_account as inactive when Meta returns OAuth error 190.
 */
export async function deactivateMetaAccountIfRevoked(
  socialAccountId: string,
  errResponse: any
): Promise<boolean> {
  const code = errResponse?.error?.code;
  if (code !== 190) return false;

  try {
    const admin = createAdminClient();
    await admin
      .from("social_accounts")
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", socialAccountId);
    return true;
  } catch (err) {
    console.warn("Failed to mark Meta account inactive after error 190:", err);
    return false;
  }
}
