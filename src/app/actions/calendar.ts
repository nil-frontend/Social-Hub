"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { getValidMetaToken } from "@/lib/meta/token-manager";
import { validateFacebookScheduleWindow } from "@/lib/validation/schemas";
import { cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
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
      const associatedTasks = (tasksByDraftId[draft.id] || []).filter(
        (t) => t.status !== "cancelled"
      );

      if (associatedTasks.length > 0) {
        for (const task of associatedTasks) {
          const channel = task.social_accounts;
          const platform = (channel?.platform as Platform) || "youtube";
          const scheduledTimeMs = draft.scheduled_publish_at
            ? new Date(draft.scheduled_publish_at).getTime()
            : NaN;
          const isFutureScheduled =
            !Number.isNaN(scheduledTimeMs) && scheduledTimeMs > Date.now();
          const isNativeAutoPublisher = platform !== "instagram";

          let status: DropStatus = "scheduled";
          if (task.status === "failed") {
            status = "failed";
          } else if (task.status === "published") {
            status = isNativeAutoPublisher && isFutureScheduled ? "scheduled" : "published";
          } else if (task.status === "scheduled") {
            status = isNativeAutoPublisher && !isFutureScheduled ? "published" : "scheduled";
          }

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
 * Reschedules a drop's release date/time across Supabase AND synced external platforms (YouTube/Facebook/IG Queue).
 */
export async function rescheduleDropAction(
  draftId: string,
  newDateTimeIso: string
): Promise<{ success: boolean; error?: string; warning?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please sign in." };
    }

    if (!draftId || !newDateTimeIso) {
      return { success: false, error: "Missing draft ID or release timestamp." };
    }

    const scheduledDate = new Date(newDateTimeIso);
    if (isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
      return { success: false, error: "Scheduled release time must be in the future." };
    }

    const isoString = scheduledDate.toISOString();
    const supabase = await createClient();

    // 1. Fetch associated tasks so we can sync external APIs
    const { data: tasks } = await supabase
      .from("publish_tasks")
      .select(`
        id, status, platform_video_id, social_account_id,
        social_accounts ( platform, account_name )
      `)
      .eq("draft_id", draftId)
      .eq("user_id", user.id);

    const warnings: string[] = [];

    for (const task of tasks || []) {
      const platform = (task.social_accounts as any)?.platform as Platform | undefined;
      const accountName = (task.social_accounts as any)?.account_name || "Channel";

      if (platform === "facebook" && task.platform_video_id) {
        const fbWin = validateFacebookScheduleWindow(isoString);
        if (!fbWin.valid) {
          return { success: false, error: fbWin.error };
        }
        try {
          const { accessToken } = await getValidMetaToken(task.social_account_id);
          const fbRes = await fetch(
            `https://graph.facebook.com/v21.0/${task.platform_video_id}`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                scheduled_publish_time: Math.floor(scheduledDate.getTime() / 1000),
              }),
            }
          );
          if (!fbRes.ok) {
            const errBody = await fbRes.json().catch(() => ({}));
            warnings.push(
              `Facebook (${accountName}): ${errBody?.error?.message || "Could not update schedule on Meta"}`
            );
          }
        } catch (err: any) {
          warnings.push(`Facebook (${accountName}): ${err?.message || "Sync failed"}`);
        }
      } else if (platform === "youtube" && task.platform_video_id) {
        try {
          const ytToken = await getValidAccessToken(task.social_account_id);
          const ytRes = await fetch(
            "https://www.googleapis.com/youtube/v3/videos?part=status",
            {
              method: "PUT",
              headers: {
                Authorization: `Bearer ${ytToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                id: task.platform_video_id,
                status: {
                  privacyStatus: "private",
                  publishAt: isoString,
                },
              }),
            }
          );
          if (!ytRes.ok) {
            warnings.push(`YouTube (${accountName}): Could not update publishAt on YouTube.`);
          }
        } catch (err: any) {
          warnings.push(`YouTube (${accountName}): ${err?.message || "Sync failed"}`);
        }
      } else if (platform === "instagram" && task.status === "scheduled") {
        await supabase
          .from("publish_tasks")
          .update({
            scheduled_publish_at: isoString,
            next_retry_at: null,
            error_message: null,
          })
          .eq("id", task.id)
          .eq("user_id", user.id);
      }
    }

    const { error } = await supabase
      .from("video_drafts")
      .update({
        scheduled_publish_at: isoString,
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

    return {
      success: true,
      warning: warnings.length > 0 ? warnings.join(" | ") : undefined,
    };
  } catch (err: any) {
    console.error("Exception in rescheduleDropAction:", err);
    return { success: false, error: err?.message || "Failed to reschedule drop." };
  }
}

/**
 * Cancels a scheduled drop across Supabase, queued Storage objects, and external YT/FB APIs.
 */
export async function cancelScheduledDropAction(
  draftId: string
): Promise<{ success: boolean; error?: string; warning?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please sign in." };
    }

    const supabase = await createClient();
    const admin = createAdminClient();
    const warnings: string[] = [];

    const { data: tasks } = await supabase
      .from("publish_tasks")
      .select(`
        id, status, platform_video_id, storage_path, social_account_id,
        social_accounts ( platform, account_name )
      `)
      .eq("draft_id", draftId)
      .eq("user_id", user.id);

    for (const task of tasks || []) {
      const platform = (task.social_accounts as any)?.platform as Platform | undefined;
      const accountName = (task.social_accounts as any)?.account_name || "Channel";

      if (platform === "youtube" && task.platform_video_id) {
        try {
          const ytToken = await getValidAccessToken(task.social_account_id);
          const delRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(task.platform_video_id)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${ytToken}` },
            }
          );
          if (!delRes.ok && delRes.status !== 404) {
            warnings.push(`YouTube (${accountName}): Could not delete scheduled video on YouTube.`);
          }
        } catch (err: any) {
          warnings.push(`YouTube (${accountName}): ${err?.message || "Delete sync failed"}`);
        }
      } else if (platform === "facebook" && task.platform_video_id) {
        try {
          const { accessToken } = await getValidMetaToken(task.social_account_id);
          const delRes = await fetch(
            `https://graph.facebook.com/v21.0/${task.platform_video_id}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${accessToken}` },
            }
          );
          if (!delRes.ok) {
            warnings.push(`Facebook (${accountName}): Could not delete scheduled video on Meta.`);
          }
        } catch (err: any) {
          warnings.push(`Facebook (${accountName}): ${err?.message || "Delete sync failed"}`);
        }
      }

      if (task.status === "scheduled" || task.status === "pending" || task.status === "published") {
        await supabase
          .from("publish_tasks")
          .update({
            status: "cancelled",
            completed_at: new Date().toISOString(),
          })
          .eq("id", task.id)
          .eq("user_id", user.id);
      }

      if (task.storage_path) {
        await cleanupStorageIfUnused(admin, task.storage_path, task.id);
      }
    }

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

    return {
      success: true,
      warning: warnings.length > 0 ? warnings.join(" | ") : undefined,
    };
  } catch (err: any) {
    console.error("Exception in cancelScheduledDropAction:", err);
    return { success: false, error: err?.message || "Failed to cancel drop." };
  }
}

/**
 * Deletes metadata-only scheduled drafts ("Target Queue") that have zero linked publish_tasks.
 */
export async function clearUnqueuedTargetDraftsAction(): Promise<{
  success: boolean;
  deletedCount: number;
  error?: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, deletedCount: 0, error: "Unauthorized. Please sign in." };
    }

    const supabase = await createClient();
    const { data: drafts, error: draftsError } = await supabase
      .from("video_drafts")
      .select("id")
      .eq("user_id", user.id)
      .not("scheduled_publish_at", "is", null);

    if (draftsError) {
      return { success: false, deletedCount: 0, error: draftsError.message };
    }

    const draftIds = (drafts || []).map((d) => d.id);
    if (draftIds.length === 0) {
      return { success: true, deletedCount: 0 };
    }

    const { data: activeTasks, error: tasksError } = await supabase
      .from("publish_tasks")
      .select("draft_id")
      .in("draft_id", draftIds)
      .neq("status", "cancelled");

    if (tasksError) {
      return { success: false, deletedCount: 0, error: tasksError.message };
    }

    const draftsWithTasks = new Set((activeTasks || []).map((t) => t.draft_id).filter(Boolean));
    const orphanIds = draftIds.filter((id) => !draftsWithTasks.has(id));

    if (orphanIds.length === 0) {
      return { success: true, deletedCount: 0 };
    }

    const { data: deleted, error: deleteError } = await supabase
      .from("video_drafts")
      .delete()
      .in("id", orphanIds)
      .eq("user_id", user.id)
      .select("id");

    if (deleteError) {
      return { success: false, deletedCount: 0, error: deleteError.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");

    return {
      success: true,
      deletedCount: deleted?.length || 0,
    };
  } catch (err: any) {
    console.error("Exception in clearUnqueuedTargetDraftsAction:", err);
    return {
      success: false,
      deletedCount: 0,
      error: err?.message || "Failed to clear unqueued drafts.",
    };
  }
}
