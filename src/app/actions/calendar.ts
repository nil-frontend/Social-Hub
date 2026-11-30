"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";
import type { CalendarDrop, DropStatus } from "@/types/calendar";
import type { Platform } from "@/types/database";

/**
 * Fetches all scheduled drops across YouTube, Facebook, and Instagram for the current user.
 */
export async function getScheduledDrops(): Promise<CalendarDrop[]> {
  try {
    const user = await getCurrentUser();
    if (!user) return [];

    const supabase = await createClient();

    // 1. Fetch all drafts that have a scheduled_publish_at timestamp
    const { data: drafts, error: draftsError } = await supabase
      .from("video_drafts")
      .select("*")
      .eq("user_id", user.id)
      .not("scheduled_publish_at", "is", null)
      .order("scheduled_publish_at", { ascending: true });

    if (draftsError) {
      console.error("Error fetching scheduled drafts:", draftsError);
      return [];
    }

    if (!drafts || drafts.length === 0) {
      return [];
    }

    const draftIds = drafts.map((d) => d.id);

    // 2. Fetch associated publish tasks for these drafts
    const { data: tasks, error: tasksError } = await supabase
      .from("publish_tasks")
      .select(`
        *,
        social_accounts (
          id,
          account_name,
          account_avatar_url,
          platform
        )
      `)
      .in("draft_id", draftIds);

    if (tasksError) {
      console.warn("Error fetching tasks for scheduled drafts:", tasksError);
    }

    // Map tasks by draft_id
    const tasksByDraftId: Record<string, any[]> = {};
    for (const t of tasks || []) {
      if (!t.draft_id) continue;
      if (!tasksByDraftId[t.draft_id]) {
        tasksByDraftId[t.draft_id] = [];
      }
      tasksByDraftId[t.draft_id].push(t);
    }

    const drops: CalendarDrop[] = [];

    // 3. Transform drafts and tasks into unified CalendarDrop objects
    for (const draft of drafts) {
      const associatedTasks = tasksByDraftId[draft.id] || [];

      if (associatedTasks.length > 0) {
        for (const task of associatedTasks) {
          const channel = task.social_accounts;
          const status: DropStatus =
            task.status === "published"
              ? "published"
              : task.status === "failed"
              ? "failed"
              : "scheduled";

          drops.push({
            id: task.id,
            draftId: draft.id,
            title: draft.title || "Untitled Video",
            description: draft.description || "",
            scheduledAt: draft.scheduled_publish_at,
            platform: (channel?.platform as Platform) || "youtube",
            channelName: channel?.account_name || "Connected Channel",
            channelAvatarUrl: channel?.account_avatar_url || null,
            thumbnailUrl: draft.thumbnail_url || null,
            status,
            platformVideoId: task.platform_video_id || null,
            platformVideoUrl: task.platform_video_url || null,
            errorMessage: task.error_message || null,
            createdAt: draft.created_at,
          });
        }
      } else {
        // Scheduled draft with no tasks dispatched yet
        drops.push({
          id: `draft-${draft.id}`,
          draftId: draft.id,
          title: draft.title || "Untitled Video",
          description: draft.description || "",
          scheduledAt: draft.scheduled_publish_at,
          platform: "youtube",
          channelName: "Target Queue",
          channelAvatarUrl: null,
          thumbnailUrl: draft.thumbnail_url || null,
          status: "scheduled",
          createdAt: draft.created_at,
        });
      }
    }

    // Sort chronologically by scheduledAt
    drops.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

    return drops;
  } catch (err) {
    console.error("Exception in getScheduledDrops:", err);
    return [];
  }
}

/**
 * Reschedules a drop's release date and time in Supabase.
 */
export async function rescheduleDropAction(
  draftId: string,
  newDateTimeIso: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please sign in." };
    }

    if (!draftId || !newDateTimeIso) {
      return { success: false, error: "Missing draft ID or release timestamp." };
    }

    const scheduledDate = new Date(newDateTimeIso);
    if (isNaN(scheduledDate.getTime())) {
      return { success: false, error: "Invalid date format provided." };
    }

    const supabase = await createClient();

    const { error } = await supabase
      .from("video_drafts")
      .update({
        scheduled_publish_at: scheduledDate.toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", draftId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Error updating scheduled date:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");
    revalidatePath("/history");

    return { success: true };
  } catch (err: any) {
    console.error("Exception in rescheduleDropAction:", err);
    return { success: false, error: err?.message || "Failed to reschedule drop." };
  }
}

/**
 * Cancels a scheduled drop by clearing scheduled_publish_at on the draft.
 */
export async function cancelScheduledDropAction(
  draftId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please sign in." };
    }

    const supabase = await createClient();

    const { error } = await supabase
      .from("video_drafts")
      .update({
        scheduled_publish_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", draftId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Error cancelling scheduled drop:", error);
      return { success: false, error: error.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");
    revalidatePath("/history");

    return { success: true };
  } catch (err: any) {
    console.error("Exception in cancelScheduledDropAction:", err);
    return { success: false, error: err?.message || "Failed to cancel drop." };
  }
}
