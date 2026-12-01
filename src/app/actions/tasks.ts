"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";
import type { PublishTask, PublishTaskStatus } from "@/types/database";

export interface PublishTaskWithDetails extends PublishTask {
  channel_name: string;
  channel_avatar_url: string | null;
  video_title: string;
  scheduled_publish_at: string | null;
  platform?: "youtube" | "facebook" | "instagram";
}

/**
 * Creates pending publishing task records in Supabase for each destination channel.
 */
export async function createPublishTasks(params: {
  draftId?: string | null;
  channelIds: string[];
}): Promise<{ tasks: { id: string; social_account_id: string }[]; error: string | null }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { tasks: [], error: "Unauthorized" };
    }

    const supabase = await createClient();
    const { draftId, channelIds } = params;

    const taskInserts = channelIds.map((channelId) => ({
      user_id: user.id,
      draft_id: draftId || null,
      social_account_id: channelId,
      status: "pending" as PublishTaskStatus,
      progress_percent: 0,
    }));

    const { data, error } = await supabase
      .from("publish_tasks")
      .insert(taskInserts)
      .select("id, social_account_id");

    if (error) throw error;

    revalidatePath("/history");
    revalidatePath("/dashboard");

    return {
      tasks: (data as { id: string; social_account_id: string }[]) || [],
      error: null,
    };
  } catch (err: any) {
    console.error("Error creating publish tasks:", err);
    return { tasks: [], error: err?.message || "Failed to create publish tasks" };
  }
}

/**
 * Updates progress and status of an active publishing task.
 */
export async function updatePublishTask(
  taskId: string,
  update: {
    status?: PublishTaskStatus;
    progress_percent?: number;
    platform_video_id?: string;
    platform_video_url?: string;
    error_message?: string;
    scheduled_publish_at?: string;
    completed_at?: string;
  }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return;

    const supabase = await createClient();
    const { error } = await supabase
      .from("publish_tasks")
      .update(update)
      .eq("id", taskId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Error updating publish task:", error);
    }
  } catch (err) {
    console.error("Exception updating publish task:", err);
  }
}

/**
 * Marks stale non-scheduled tasks stuck in pending/uploading/processing for > 1 hour as failed.
 */
async function cleanupStaleUploadTasks(supabase: any, userId: string) {
  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await supabase
      .from("publish_tasks")
      .update({
        status: "failed",
        error_message: "Upload interrupted or timed out — please retry.",
        completed_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .in("status", ["pending", "uploading", "processing"])
      .is("container_id", null)
      .lt("created_at", oneHourAgo);
  } catch (err) {
    console.warn("Failed to cleanup stale upload tasks:", err);
  }
}

/**
 * Fetches all publishing tasks with joined channel and draft details for current user.
 */
export async function getPublishHistory(): Promise<PublishTaskWithDetails[]> {
  try {
    const user = await getCurrentUser();
    if (!user) return [];

    const supabase = await createClient();
    await cleanupStaleUploadTasks(supabase, user.id);

    const { data, error } = await supabase
      .from("publish_tasks")
      .select(`
        *,
        social_accounts (
          account_name,
          account_avatar_url,
          platform
        ),
        video_drafts (
          title,
          scheduled_publish_at
        )
      `)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data || []).map((row: any) => ({
      id: row.id,
      user_id: row.user_id,
      draft_id: row.draft_id,
      social_account_id: row.social_account_id,
      status: row.status,
      progress_percent: row.progress_percent,
      platform_video_id: row.platform_video_id,
      platform_video_url: row.platform_video_url,
      error_message: row.error_message,
      started_at: row.started_at,
      completed_at: row.completed_at,
      created_at: row.created_at,
      channel_name: row.social_accounts?.account_name || "Social Account",
      channel_avatar_url: row.social_accounts?.account_avatar_url || null,
      platform: (row.social_accounts?.platform || "youtube") as "youtube" | "facebook" | "instagram",
      video_title: row.video_drafts?.title || "Untitled Video",
      scheduled_publish_at:
        row.scheduled_publish_at || row.video_drafts?.scheduled_publish_at || null,
    }));
  } catch (err) {
    console.error("Error fetching publish history:", err);
    return [];
  }
}

/**
 * Fetches overview metrics for the dashboard in parallel using header count.
 */
export async function getPublishStats(): Promise<{
  totalPublished: number;
  totalScheduled: number;
}> {
  try {
    const user = await getCurrentUser();
    if (!user) return { totalPublished: 0, totalScheduled: 0 };

    const supabase = await createClient();

    const [publishedRes, scheduledRes] = await Promise.all([
      supabase
        .from("publish_tasks")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("status", "published"),
      supabase
        .from("video_drafts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .not("scheduled_publish_at", "is", null),
    ]);

    return {
      totalPublished: publishedRes.count ?? 0,
      totalScheduled: scheduledRes.count ?? 0,
    };
  } catch (err) {
    console.error("Error fetching publish stats:", err);
    return { totalPublished: 0, totalScheduled: 0 };
  }
}

/**
 * Re-queues a failed Instagram task that still has its video backed in Supabase Storage.
 */
export async function retryScheduledTaskAction(
  taskId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized" };
    }

    const supabase = await createClient();
    const { data: task, error: fetchErr } = await supabase
      .from("publish_tasks")
      .select("id, status, storage_path")
      .eq("id", taskId)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !task) {
      return { success: false, error: "Task not found." };
    }

    if (!task.storage_path) {
      return {
        success: false,
        error: "No backed-up storage file exists for this immediate upload. Please upload again.",
      };
    }

    const retryAt = new Date(Date.now() + 15_000).toISOString();
    const { error: updateErr } = await supabase
      .from("publish_tasks")
      .update({
        status: "scheduled",
        container_id: null,
        retry_count: 0,
        next_retry_at: null,
        scheduled_publish_at: retryAt,
        error_message: null,
      })
      .eq("id", taskId)
      .eq("user_id", user.id);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    revalidatePath("/history");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Retry failed" };
  }
}
