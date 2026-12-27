"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { parseFacebookProfileInput } from "@/lib/meta/facebook-profile";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { uuidSchema } from "@/lib/validation/schemas";
import type { FacebookTesterRequest } from "@/types/database";

const MAX_ACTIVE_TESTER_REQUESTS = 5;

const REQUEST_COLUMNS =
  "id, user_id, facebook_profile_id, submitted_input, status, admin_note, invited_at, connected_at, created_at, updated_at";

/**
 * Fetches all Facebook Tester onboarding requests submitted by the authenticated user.
 */
export async function getMyFacebookTesterRequestsAction(): Promise<
  FacebookTesterRequest[]
> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];

    const supabase = await createClient();
    const [activeRes, recentRes] = await Promise.all([
      supabase
        .from("facebook_tester_requests")
        .select(REQUEST_COLUMNS)
        .eq("user_id", auth.user.id)
        .in("status", ["pending_admin", "invite_sent"])
        .order("created_at", { ascending: false }),
      supabase
        .from("facebook_tester_requests")
        .select(REQUEST_COLUMNS)
        .eq("user_id", auth.user.id)
        .not("status", "in", "(pending_admin,invite_sent)")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    if (activeRes.error || recentRes.error) {
      console.error(
        "Failed to fetch Facebook tester requests:",
        activeRes.error?.message || recentRes.error?.message
      );
      return [];
    }

    return [
      ...((activeRes.data as FacebookTesterRequest[]) || []),
      ...((recentRes.data as FacebookTesterRequest[]) || []),
    ].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  } catch (err) {
    console.error(
      "Exception fetching Facebook tester requests:",
      err instanceof Error ? err.message : "unknown"
    );
    return [];
  }
}

/**
 * Submits a Facebook Profile ID, username, or profile URL for manual Meta Tester invitation.
 * Note: Unlike Instagram, Facebook OAuth connects Pages rather than the personal profile,
 * so having an existing Page connected does not block submitting another profile ID.
 */
export async function submitFacebookTesterRequestAction(rawInput: string): Promise<{
  success: boolean;
  request?: FacebookTesterRequest;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    if (typeof rawInput !== "string") {
      return {
        success: false,
        error: "Please enter a valid Facebook Profile ID, username, or profile link.",
      };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.TESTER_REQUEST_SUBMIT,
      `user:${user.id}`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before submitting another profile ID.`,
      };
    }

    const cleanedInput = rawInput.replace(/[\u0000-\u001F\u007F]/g, "").trim();
    const parsed = parseFacebookProfileInput(cleanedInput);
    if (!parsed.ok) {
      return { success: false, error: parsed.error };
    }

    const supabase = await createClient();

    const { count: activeCount, error: countErr } = await supabase
      .from("facebook_tester_requests")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("status", ["pending_admin", "invite_sent"]);

    if (countErr) {
      console.error("Error checking Facebook tester request count:", countErr.message);
      return {
        success: false,
        error: "Could not verify active requests right now. Please try again.",
      };
    }

    if ((activeCount ?? 0) >= MAX_ACTIVE_TESTER_REQUESTS) {
      return {
        success: false,
        error: `You can have at most ${MAX_ACTIVE_TESTER_REQUESTS} pending Facebook tester requests at a time.`,
      };
    }

    // Omit `status` on insert so Postgres applies DEFAULT 'pending_admin' matching column grants.
    const { data: inserted, error: insertErr } = await supabase
      .from("facebook_tester_requests")
      .insert({
        user_id: user.id,
        facebook_profile_id: parsed.profileId,
        submitted_input: cleanedInput.slice(0, 300),
      })
      .select(REQUEST_COLUMNS)
      .single();

    if (insertErr) {
      if (insertErr.code === "23505") {
        return {
          success: false,
          error: `${parsed.profileId} already has an active tester request in review.`,
        };
      }
      if (insertErr.message?.includes("MAX_ACTIVE_FB_TESTER_REQUESTS")) {
        return {
          success: false,
          error: `You can have at most ${MAX_ACTIVE_TESTER_REQUESTS} pending Facebook tester requests at a time.`,
        };
      }
      console.error("Error submitting Facebook tester request:", insertErr.message);
      return {
        success: false,
        error: "Could not submit your Facebook Profile ID. Please verify it and try again.",
      };
    }

    revalidatePath("/channels");
    revalidatePath("/dashboard");

    return {
      success: true,
      request: inserted as FacebookTesterRequest,
    };
  } catch (err) {
    console.error(
      "Exception submitting Facebook tester request:",
      err instanceof Error ? err.message : "unknown"
    );
    return {
      success: false,
      error: "Failed to submit Facebook tester request.",
    };
  }
}

/**
 * Cancels a user's pending_admin Facebook tester request before an invite is sent.
 */
export async function cancelFacebookTesterRequestAction(requestId: string): Promise<{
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
      `user:${auth.user.id}:fb_tester_cancel`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before updating requests.`,
      };
    }

    const supabase = await createClient();
    const { data: deleted, error } = await supabase
      .from("facebook_tester_requests")
      .delete()
      .eq("id", parsedId.data)
      .eq("user_id", auth.user.id)
      .eq("status", "pending_admin")
      .select("id");

    if (error) {
      console.error("Error cancelling Facebook tester request:", error.message);
      return { success: false, error: "Could not cancel request. Please try again." };
    }

    if (!deleted || deleted.length === 0) {
      return {
        success: false,
        error: "Request could not be cancelled (it may already be invited or removed).",
      };
    }

    revalidatePath("/channels");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err) {
    console.error(
      "Exception cancelling Facebook tester request:",
      err instanceof Error ? err.message : "unknown"
    );
    return {
      success: false,
      error: "Failed to cancel request.",
    };
  }
}
