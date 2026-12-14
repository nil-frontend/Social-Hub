import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken } from "@/lib/crypto";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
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

export interface MetaErrorDetails {
  code: number | null;
  subcode: number | null;
  type: string | null;
  fbtraceId: string | null;
  httpStatus: number | null;
  isTransient: boolean;
  isRevoked: boolean;
  userTitle: string | null;
  userMsg: string | null;
  rawMessage: string;
  formattedMessage: string;
}

/**
 * Extracts structured, non-secret diagnostic metadata from a Meta Graph API
 * error response and maps common error codes to actionable user messages.
 */
export function parseMetaErrorDetails(
  errResponse: any,
  fallbackMessage: string,
  httpStatus?: number
): MetaErrorDetails {
  const metaError = errResponse?.error;
  const status = typeof httpStatus === "number" ? httpStatus : null;

  if (!metaError || typeof metaError !== "object") {
    const isTransientHttp =
      status !== null && (status >= 500 || status === 429 || status === 408);
    return {
      code: null,
      subcode: null,
      type: null,
      fbtraceId: null,
      httpStatus: status,
      isTransient: isTransientHttp,
      isRevoked: false,
      userTitle: null,
      userMsg: null,
      rawMessage: fallbackMessage.slice(0, 500),
      formattedMessage: fallbackMessage,
    };
  }

  const code = typeof metaError.code === "number" ? metaError.code : null;
  const subcode =
    typeof metaError.error_subcode === "number" ? metaError.error_subcode : null;
  const type =
    typeof metaError.type === "string" ? metaError.type.slice(0, 80) : null;
  const fbtraceId =
    typeof metaError.fbtrace_id === "string"
      ? metaError.fbtrace_id.slice(0, 128)
      : null;
  const userTitle =
    typeof metaError.error_user_title === "string"
      ? metaError.error_user_title.slice(0, 160)
      : null;
  const userMsg =
    typeof metaError.error_user_msg === "string"
      ? metaError.error_user_msg.slice(0, 500)
      : null;
  const rawMessage = String(metaError.message || fallbackMessage).slice(0, 500);

  const isRevoked = code === 190;
  const isTransient =
    metaError.is_transient === true ||
    code === 1 ||
    code === 2 ||
    code === 4 ||
    code === 17 ||
    code === 341 ||
    (status !== null && (status >= 500 || status === 429 || status === 408));

  let formattedMessage = rawMessage;
  if (code === 190) {
    if (subcode === 463 || subcode === 467) {
      formattedMessage =
        "Meta access token has expired or been revoked. Please reconnect your account in Channels.";
    } else {
      formattedMessage = `Meta authentication error: ${rawMessage}. Please reconnect your account.`;
    }
  } else if (code === 368 || code === 4 || code === 17) {
    formattedMessage =
      "Meta rate limit reached. Please wait a few minutes before publishing again.";
  } else if (code === 200 || code === 10) {
    formattedMessage = `Permission error: ${rawMessage}. Ensure your Meta user has permissions to publish on this Page.`;
  } else if (userMsg && userMsg !== rawMessage) {
    formattedMessage = `${rawMessage} (${userMsg})`;
  }

  return {
    code,
    subcode,
    type,
    fbtraceId,
    httpStatus: status,
    isTransient,
    isRevoked,
    userTitle,
    userMsg,
    rawMessage,
    formattedMessage,
  };
}

/**
 * Parses and maps Meta Graph API error responses into actionable user-friendly messages.
 */
export function formatMetaApiError(errResponse: any, fallbackMessage: string): string {
  return parseMetaErrorDetails(errResponse, fallbackMessage).formattedMessage;
}

/**
 * Builds a structured, token-free error JSON payload for Meta upload Route Handlers.
 */
export function buildMetaErrorJsonPayload(params: {
  errResponse: unknown;
  fallbackMessage: string;
  httpStatus: number;
  stage: string;
}) {
  const details = parseMetaErrorDetails(
    params.errResponse,
    params.fallbackMessage,
    params.httpStatus
  );
  const errorCode = details.code ? `META_${details.code}` : `META_HTTP_${params.httpStatus}`;
  const errorDetails = sanitizeErrorDetails({
    stage: params.stage,
    meta_code: details.code,
    meta_subcode: details.subcode,
    meta_type: details.type,
    http_status: params.httpStatus,
    is_transient: details.isTransient,
    fbtrace_id: details.fbtraceId,
    user_title: details.userTitle,
    user_msg: details.userMsg,
    raw_message: details.rawMessage,
  });

  return {
    error: details.formattedMessage,
    errorCode,
    errorStage: params.stage,
    isTransient: details.isTransient,
    errorDetails,
  };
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
