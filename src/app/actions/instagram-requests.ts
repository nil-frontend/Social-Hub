"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { parseInstagramHandleInput } from "@/lib/meta/instagram-handle";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { uuidSchema } from "@/lib/validation/schemas";
import type { InstagramTesterRequest } from "@/types/database";

const MAX_ACTIVE_TESTER_REQUESTS = 5;

const REQUEST_COLUMNS =
  "id, user_id, instagram_username, submitted_input, status, admin_note, invited_at, connected_at, created_at, updated_at";

/**
 * Fetches all Instagram Tester onboarding requests submitted by the authenticated user.
 */
export async function getMyInstagramTesterRequestsAction(): Promise<
  InstagramTesterRequest[]
> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("instagram_tester_requests")
      .select(REQUEST_COLUMNS)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      console.error("Failed to fetch Instagram tester requests:", error);
      return [];
    }

    return (data as InstagramTesterRequest[]) || [];
  } catch (err) {
    console.error("Exception fetching Instagram tester requests:", err);
    return [];
  }
}

/**
 * Submits an Instagram @username or profile link for manual Meta Tester invitation.
 */
export async function submitInstagramTesterRequestAction(rawInput: string): Promise<{
  success: boolean;
  request?: InstagramTesterRequest;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    const rl = await checkRateLimit(
      RATE_LIMITS.DRAFT_MUTATION,
      `user:${user.id}:ig_tester_submit`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before submitting another handle.`,
      };
    }

    const parsed = parseInstagramHandleInput(rawInput);
    if (!parsed.ok) {
      return { success: false, error: parsed.error };
    }

    const supabase = await createClient();

    // Prevent submitting an Instagram handle that is already connected & active
    const { data: existingConnected } = await supabase
      .from("social_accounts")
      .select("id, account_name, platform_metadata")
      .eq("user_id", user.id)
      .eq("platform", "instagram")
      .eq("is_active", true);

    const alreadyConnected = (existingConnected || []).some((acc) => {
      const metaHandle =
        typeof (acc.platform_metadata as any)?.username === "string"
          ? String((acc.platform_metadata as any).username).toLowerCase()
          : "";
      const accountHandle = (acc.account_name || "")
        .replace(/^@+/, "")
        .trim()
        .toLowerCase();
      return metaHandle === parsed.username || accountHandle === parsed.username;
    });

    if (alreadyConnected) {
      return {
        success: false,
        error: `@${parsed.username} is already connected to your workspace.`,
      };
    }

    const { count: activeCount } = await supabase
      .from("instagram_tester_requests")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("status", ["pending_admin", "invite_sent"]);

    if ((activeCount ?? 0) >= MAX_ACTIVE_TESTER_REQUESTS) {
      return {
        success: false,
        error: `You can have at most ${MAX_ACTIVE_TESTER_REQUESTS} pending Instagram tester requests at a time.`,
      };
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("instagram_tester_requests")
      .insert({
        user_id: user.id,
        instagram_username: parsed.username,
        submitted_input: rawInput.trim().slice(0, 250),
      })
      .select(REQUEST_COLUMNS)
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return {
          success: false,
          error: `@${parsed.username} already has an active tester request in review.`,
        };
      }
      console.error("Error submitting Instagram tester request:", insertErr);
      return { success: false, error: insertErr.message };
    }

    revalidatePath("/channels");
    revalidatePath("/dashboard");

    return {
      success: true,
      request: inserted as InstagramTesterRequest,
    };
  } catch (err: any) {
    console.error("Exception submitting Instagram tester request:", err);
    return {
      success: false,
      error: err?.message || "Failed to submit Instagram request.",
    };
  }
}

/**
 * Cancels a user's pending_admin Instagram tester request before an invite is sent.
 */
export async function cancelInstagramTesterRequestAction(requestId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }

    const parsedId = uuidSchema.safeParse(requestId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid request ID." };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.DRAFT_MUTATION,
      `user:${auth.user.id}:ig_tester_cancel`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before updating requests.`,
      };
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("instagram_tester_requests")
      .delete()
      .eq("id", parsedId.data)
      .eq("user_id", auth.user.id)
      .eq("status", "pending_admin");

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/channels");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to cancel request.",
    };
  }
}
