"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { revalidatePath } from "next/cache";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { getValidMetaToken } from "@/lib/meta/token-manager";
import { uuidSchema, validateFacebookScheduleWindow } from "@/lib/validation/schemas";
import { cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import type { CalendarDrop, DropStatus } from "@/types/calendar";
import type { Platform } from "@/types/database";

/**
 * Fetches all scheduled drops across YouTube, Facebook, and Instagram for the current user.
 */
export async function getScheduledDrops(): Promise<CalendarDrop[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];
    const { user } = auth;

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
          const effectiveScheduledAt = task.scheduled_publish_at || draft.scheduled_publish_at;
          const resolved = resolveEffectiveTaskStatus({
            status: task.status,
            platform,
            scheduledPublishAt: effectiveScheduledAt,
          });
          const status: DropStatus =
            resolved === "failed"
              ? "failed"
              : resolved === "published"
              ? "published"
              : "scheduled";

          drops.push({
            id: task.id,
            draftId: draft.id,
            title: draft.title || "Untitled Video",
            description: draft.description || "",
            scheduledAt: effectiveScheduledAt,
            platform,
            channelId: channel?.id || task.social_account_id || null,
            channelName: channel?.account_name || "Connected Channel",
            channelAvatarUrl: channel?.account_avatar_url || null,
            thumbnailUrl: draft.thumbnail_url || null,
            status,
            platformVideoId: task.platform_video_id || null,
            platformVideoUrl: task.platform_video_url || null,
            errorMessage: task.error_message || null,
            errorCode: task.error_code || null,
            errorStage: task.error_stage || null,
            errorDetails:
              (task.error_details as Record<string, unknown> | null) || null,
            retryCount: task.retry_count ?? 0,
            canRetry:
              status === "failed" &&
              platform === "instagram" &&
              (task.retry_count ?? 0) < 10 &&
              Boolean(task.storage_path || task.hosted_video_url),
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
 * Reschedules a drop's release date/time across Supabase AND its external platform (YouTube/Facebook/IG Queue).
 * When `taskId` is provided (and not a `draft-...` placeholder), only that specific channel task is updated
 * so sibling channels under the same draft keep their independent release schedules.
 */
export async function rescheduleDropAction(
  draftId: string,
  newDateTimeIso: string,
  taskId?: string
): Promise<{ success: boolean; error?: string; warning?: string }> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    if (!uuidSchema.safeParse(draftId).success) {
      return { success: false, error: "Invalid draft ID." };
    }

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:reschedule`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `Too many schedule changes. Please wait ${rl.retryAfterSeconds}s.`,
      };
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

    const { data: ownedDraft, error: draftCheckErr } = await supabase
      .from("video_drafts")
      .select("id")
      .eq("id", draftId)
      .eq("user_id", user.id)
      .single();

    if (draftCheckErr || !ownedDraft) {
      return { success: false, error: "Scheduled draft not found." };
    }

    const rawTaskId = taskId && !taskId.startsWith("draft-") ? taskId : null;
    if (rawTaskId) {
      const parsedTaskId = uuidSchema.safeParse(rawTaskId);
      if (!parsedTaskId.success) {
        return { success: false, error: "Invalid task ID." };
      }
    }
    const validTaskId = rawTaskId;
    const isSingleTask = Boolean(validTaskId);

    // 1. Fetch associated active tasks for this draft
    const { data: allTasks, error: tasksFetchError } = await supabase
      .from("publish_tasks")
      .select(`
        id, status, retry_count, storage_path, hosted_video_url, platform_video_id, social_account_id, scheduled_publish_at,
        social_accounts ( platform, account_name )
      `)
      .eq("draft_id", draftId)
      .eq("user_id", user.id)
      .neq("status", "cancelled");

    if (tasksFetchError) {
      return { success: false, error: tasksFetchError.message };
    }

    const activeTasks = allTasks || [];
    const targetTasks = validTaskId
      ? activeTasks.filter((t) => t.id === validTaskId)
      : activeTasks;

    if (isSingleTask && targetTasks.length === 0) {
      return { success: false, error: "Scheduled channel task not found." };
    }

    const warnings: string[] = [];

    for (const task of targetTasks) {
      const platform = (task.social_accounts as any)?.platform as Platform | undefined;
      const accountName = (task.social_accounts as any)?.account_name || "Channel";

      if (task.status === "processing" || task.status === "uploading") {
        const msg = `${accountName}: Cannot reschedule while upload/publishing is already in progress.`;
        if (isSingleTask) {
          return { success: false, error: msg };
        }
        warnings.push(msg);
        continue;
      }

      const taskReleaseMs = task.scheduled_publish_at
        ? new Date(task.scheduled_publish_at).getTime()
        : 0;
      const isAlreadyLive =
        task.status === "published" && (!taskReleaseMs || taskReleaseMs <= Date.now());
      if (isAlreadyLive) {
        const msg = `${accountName}: Video is already published and live.`;
        if (isSingleTask) {
          return { success: false, error: msg };
        }
        warnings.push(msg);
        continue;
      }

      if (platform === "facebook" && task.platform_video_id) {
        const fbWin = validateFacebookScheduleWindow(isoString);
        if (!fbWin.valid) {
          return { success: false, error: fbWin.error };
        }
        try {
          const { accessToken } = await getValidMetaToken(
            task.social_account_id,
            "facebook",
            user.id
          );
          const fbRes = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(task.platform_video_id)}`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                scheduled_publish_time: Math.floor(scheduledDate.getTime() / 1000),
              }),
              signal: AbortSignal.timeout(15_000),
            }
          );
          if (!fbRes.ok) {
            const errBody = await fbRes.json().catch(() => ({}));
            const msg = `Facebook (${accountName}): ${
              errBody?.error?.message || "Could not update schedule on Meta."
            }`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }
        } catch (err: any) {
          const msg = `Facebook (${accountName}): ${err?.message || "Sync failed"}`;
          if (isSingleTask) {
            return { success: false, error: msg };
          }
          warnings.push(msg);
          continue;
        }

        await supabase
          .from("publish_tasks")
          .update({ scheduled_publish_at: isoString })
          .eq("id", task.id)
          .eq("user_id", user.id);
      } else if (platform === "youtube" && task.platform_video_id) {
        try {
          const ytToken = await getValidAccessToken(task.social_account_id, user.id);

          // Fetch existing video status first so we preserve fields like selfDeclaredMadeForKids
          const getRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(
              task.platform_video_id
            )}`,
            {
              headers: { Authorization: `Bearer ${ytToken}` },
              signal: AbortSignal.timeout(15_000),
            }
          );
          const getJson = await getRes.json().catch(() => ({}));
          if (!getRes.ok) {
            const detail = getJson?.error?.message || `HTTP ${getRes.status}`;
            const msg = `YouTube (${accountName}): Could not read video status (${detail}).`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }

          const existingStatus = getJson?.items?.[0]?.status;
          if (!existingStatus) {
            const msg = `YouTube (${accountName}): Video was not found on YouTube (it may have been deleted).`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }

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
                  ...existingStatus,
                  privacyStatus: "private",
                  publishAt: isoString,
                },
              }),
              signal: AbortSignal.timeout(15_000),
            }
          );
          if (!ytRes.ok) {
            const errJson = await ytRes.json().catch(() => ({}));
            const rawDetail = String(errJson?.error?.message || "");
            const isScopeError =
              ytRes.status === 403 &&
              /insufficient|scope|permission/i.test(rawDetail);
            const msg = isScopeError
              ? `YouTube (${accountName}): Insufficient permission to edit schedule. Reconnect this channel in Channels to grant YouTube edit access.`
              : `YouTube (${accountName}): ${rawDetail || "Could not update publishAt on YouTube."}`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }
        } catch (err: any) {
          const msg = `YouTube (${accountName}): ${err?.message || "Sync failed"}`;
          if (isSingleTask) {
            return { success: false, error: msg };
          }
          warnings.push(msg);
          continue;
        }

        await supabase
          .from("publish_tasks")
          .update({ scheduled_publish_at: isoString })
          .eq("id", task.id)
          .eq("user_id", user.id);
      } else if (platform === "instagram" && (task.status === "scheduled" || task.status === "failed")) {
        if (task.status === "failed") {
          const currentRetries = Number((task as { retry_count?: number | null }).retry_count ?? 0);
          const hasMediaBackup = Boolean(
            (task as { storage_path?: string | null }).storage_path ||
              (task as { hosted_video_url?: string | null }).hosted_video_url
          );
          if (!hasMediaBackup) {
            const msg = `Instagram (${accountName}): No stored video backup or Hosted URL remains to reschedule this failed task.`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }
          if (currentRetries >= 10) {
            const msg = `Instagram (${accountName}): Maximum retry limit reached for this task.`;
            if (isSingleTask) {
              return { success: false, error: msg };
            }
            warnings.push(msg);
            continue;
          }

          const { error: igRetryErr } = await supabase
            .from("publish_tasks")
            .update({
              status: "scheduled",
              container_id: null,
              retry_count: currentRetries + 1,
              scheduled_publish_at: isoString,
              next_retry_at: null,
              error_message: null,
            })
            .eq("id", task.id)
            .eq("user_id", user.id);

          if (igRetryErr) {
            return { success: false, error: igRetryErr.message };
          }
        } else {
          const { error: igUpdateError } = await supabase
            .from("publish_tasks")
            .update({
              status: "scheduled",
              scheduled_publish_at: isoString,
              next_retry_at: null,
              error_message: null,
            })
            .eq("id", task.id)
            .eq("user_id", user.id);

          if (igUpdateError) {
            return { success: false, error: igUpdateError.message };
          }
        }
      } else {
        const { error: taskUpdateError } = await supabase
          .from("publish_tasks")
          .update({ scheduled_publish_at: isoString })
          .eq("id", task.id)
          .eq("user_id", user.id);

        if (taskUpdateError) {
          return { success: false, error: taskUpdateError.message };
        }
      }
    }

    // Update parent draft timestamp ONLY if there are no other active tasks sharing this draft
    if (!isSingleTask || activeTasks.length <= 1) {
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
 * When `taskId` is provided (and not a `draft-...` placeholder), only that channel task is cancelled
 * and `video_drafts.scheduled_publish_at` is cleared only if no active tasks remain on the draft.
 */
export async function cancelScheduledDropAction(
  draftId: string,
  taskId?: string
): Promise<{ success: boolean; error?: string; warning?: string }> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    if (!uuidSchema.safeParse(draftId).success) {
      return { success: false, error: "Invalid draft ID." };
    }

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:cancel`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before cancelling more drops.`,
      };
    }

    const supabase = await createClient();
    const admin = createAdminClient();
    const warnings: string[] = [];

    const validTaskId = taskId && !taskId.startsWith("draft-") ? taskId : null;
    const isSingleTask = Boolean(validTaskId);

    const { data: allTasks } = await supabase
      .from("publish_tasks")
      .select(`
        id, status, platform_video_id, storage_path, social_account_id, scheduled_publish_at,
        social_accounts ( platform, account_name )
      `)
      .eq("draft_id", draftId)
      .eq("user_id", user.id)
      .neq("status", "cancelled");

    const activeTasks = allTasks || [];
    const targetTasks = validTaskId
      ? activeTasks.filter((t) => t.id === validTaskId)
      : activeTasks;

    if (isSingleTask && targetTasks.length === 0) {
      return { success: false, error: "Scheduled channel task not found." };
    }

    const targetTaskIds = new Set(targetTasks.map((t) => t.id));

    for (const task of targetTasks) {
      const platform = (task.social_accounts as any)?.platform as Platform | undefined;
      const accountName = (task.social_accounts as any)?.account_name || "Channel";
      const scheduledMs = task.scheduled_publish_at
        ? new Date(task.scheduled_publish_at).getTime()
        : NaN;
      const isFutureScheduled = !Number.isNaN(scheduledMs) && scheduledMs > Date.now();
      const canDeleteExternal = task.status === "scheduled" || isFutureScheduled;

      if (!canDeleteExternal && task.status === "published") {
        warnings.push(`${accountName}: Already published live; removed only from Hub schedule.`);
      } else if (platform === "youtube" && task.platform_video_id) {
        try {
          const ytToken = await getValidAccessToken(task.social_account_id, user.id);
          const delRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(task.platform_video_id)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${ytToken}` },
              signal: AbortSignal.timeout(15_000),
            }
          );
          if (!delRes.ok && delRes.status !== 404) {
            const errJson = await delRes.json().catch(() => ({}));
            const rawDetail = String(errJson?.error?.message || "");
            const isScopeError =
              delRes.status === 403 &&
              /insufficient|scope|permission/i.test(rawDetail);
            warnings.push(
              isScopeError
                ? `YouTube (${accountName}): Insufficient permission to delete scheduled video. Reconnect this channel in Channels.`
                : `YouTube (${accountName}): Could not delete scheduled video on YouTube.`
            );
          }
        } catch (err: any) {
          warnings.push(`YouTube (${accountName}): ${err?.message || "Delete sync failed"}`);
        }
      } else if (platform === "facebook" && task.platform_video_id) {
        try {
          const { accessToken } = await getValidMetaToken(
            task.social_account_id,
            "facebook",
            user.id
          );
          const delRes = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(task.platform_video_id)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(15_000),
            }
          );
          if (!delRes.ok) {
            warnings.push(`Facebook (${accountName}): Could not delete scheduled video on Meta.`);
          }
        } catch (err: any) {
          warnings.push(`Facebook (${accountName}): ${err?.message || "Delete sync failed"}`);
        }
      }

      if (
        task.status === "scheduled" ||
        task.status === "pending" ||
        task.status === "processing" ||
        (task.status === "published" && isFutureScheduled)
      ) {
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

    const remainingTasks = activeTasks.filter((t) => !targetTaskIds.has(t.id));
    if (!isSingleTask || remainingTasks.length === 0) {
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
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, deletedCount: 0, error: auth.error };
    }
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:clear_targets`);
    if (!rl.allowed) {
      return {
        success: false,
        deletedCount: 0,
        error: `Please wait ${rl.retryAfterSeconds}s before clearing drafts again.`,
      };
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
