"use server";

import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { revalidatePath } from "next/cache";
import { uuidSchema } from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import type { SocialAccount } from "@/types/database";

const PUBLIC_CHANNEL_COLUMNS =
  "id, user_id, platform, platform_account_id, account_name, account_avatar_url, token_expires_at, platform_metadata, is_active, connected_at, updated_at";

/**
 * Fetches all connected social accounts for the authenticated user
 * (excludes encrypted token columns revoked from client roles).
 */
export async function getConnectedChannels(): Promise<SocialAccount[]> {
  const auth = await requireApprovedUser();
  if (!auth.ok) return [];
  const { user } = auth;

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("social_accounts")
    .select(PUBLIC_CHANNEL_COLUMNS)
    .eq("user_id", user.id)
    .order("connected_at", { ascending: false });

  if (error) {
    console.error("Error fetching social accounts:", error);
    return [];
  }

  return (data as SocialAccount[]) || [];
}

/**
 * Disconnects (deletes) a connected channel owned by the authenticated user.
 */
export async function disconnectChannel(channelId: string) {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    throw new Error(auth.error);
  }
  const { user } = auth;

  const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:ch_del`);
  if (!rl.allowed) {
    throw new Error(`Please wait ${rl.retryAfterSeconds}s before updating channels.`);
  }

  const parsedId = uuidSchema.safeParse(channelId);
  if (!parsedId.success) {
    throw new Error("Invalid channel ID.");
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("social_accounts")
    .delete()
    .eq("id", parsedId.data)
    .eq("user_id", user.id);

  if (error) {
    console.error("Error disconnecting channel:", error);
    throw new Error("Failed to disconnect channel");
  }

  revalidatePath("/channels");
  revalidatePath("/dashboard");
  revalidatePath("/upload");
}

/**
 * Toggles a channel's active state for the authenticated user.
 */
export async function toggleChannelActive(channelId: string, isActive: boolean) {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    throw new Error(auth.error);
  }
  const { user } = auth;

  const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:ch_toggle`);
  if (!rl.allowed) {
    throw new Error(`Please wait ${rl.retryAfterSeconds}s before updating channels.`);
  }

  const parsedId = uuidSchema.safeParse(channelId);
  if (!parsedId.success) {
    throw new Error("Invalid channel ID.");
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("social_accounts")
    .update({ is_active: Boolean(isActive), updated_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("user_id", user.id);

  if (error) {
    console.error("Error toggling channel active state:", error);
    throw new Error("Failed to update channel state");
  }

  revalidatePath("/channels");
  revalidatePath("/upload");
}
