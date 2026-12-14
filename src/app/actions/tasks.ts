"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseBody, uuidSchema } from "@/lib/validation/schemas";
import {
  assertHostnameResolvesPublicly,
  validateSafeStoragePath,
} from "@/lib/security/url-safety";
import { normalizeHostedVideoUrl, sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
import type { PublishTask, PublishTaskStatus } from "@/types/database";

const createTasksSchema = z.object({
  draftId: uuidSchema.optional().nullable(),
  channelIds: z
    .array(uuidSchema)
    .min(1, "Select at least one channel.")
    .max(20, "Cannot dispatch to more than 20 channels in a single request."),
});

const ALLOWED_TASK_STATUSES: PublishTaskStatus[] = [
  "pending",
  "uploading",
  "processing",
  "scheduled",
  "published",
  "failed",
  "cancelled",
];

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
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { tasks: [], error: auth.error };
    }
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:tasks`);
    if (!rl.allowed) {
      return {
        tasks: [],
        error: `Rate limit reached. Please wait ${rl.retryAfterSeconds}s before dispatching more tasks.`,
      };
    }

    const parsed = parseBody(createTasksSchema, params);
    if (!parsed.success) {
      return { tasks: [], error: parsed.error };
    }

    const { draftId } = parsed.data;
    const uniqueChannelIds = Array.from(new Set(parsed.data.channelIds));
    const supabase = await createClient();

    // Verify every channel belongs to the authenticated user
    const { data: ownedChannels, error: chErr } = await supabase
      .from("social_accounts")
      .select("id")
      .eq("user_id", user.id)
      .in("id", uniqueChannelIds);

    if (chErr || !ownedChannels || ownedChannels.length !== uniqueChannelIds.length) {
      return { tasks: [], error: "One or more selected channels are invalid or unauthorized." };
    }

    // Verify draftId ownership when provided
    if (draftId) {
      const { data: ownedDraft, error: draftErr } = await supabase
        .from("video_drafts")
        .select("id")
        .eq("id", draftId)
        .eq("user_id", user.id)
        .single();

      if (draftErr || !ownedDraft) {
        return { tasks: [], error: "Video draft not found or unauthorized." };
      }
    }

    const taskInserts = uniqueChannelIds.map((channelId) => ({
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
    error_message?: string | null;
    error_code?: string | null;
    error_stage?: string | null;
    error_details?: Record<string, unknown> | null;
    scheduled_publish_at?: string;
    completed_at?: string;
  }
) {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return;
    const { user } = auth;

    const parsedId = uuidSchema.safeParse(taskId);
    if (!parsedId.success) return;

    const rl = await checkRateLimit(
      RATE_LIMITS.UPLOAD_PROXY,
      `user:${user.id}:task_update`
    );
    if (!rl.allowed) return;

    const supabase = await createClient();
    const { data: existing, error: existingErr } = await supabase
      .from("publish_tasks")
      .select("id, status, retry_count")
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .single();

    if (existingErr || !existing) return;

    // Terminal tasks cannot be reopened or modified via progress updates
    if (existing.status === "published" || existing.status === "cancelled") {
      return;
    }

    const safeUpdate: Record<string, unknown> = {};
    if (update.status && ALLOWED_TASK_STATUSES.includes(update.status)) {
      // Failed tasks must go through retryScheduledTaskAction (enforces retry_count & media checks)
      if (existing.status === "failed" && update.status !== "failed") {
        return;
      }
      if (update.status === "scheduled" && (existing.retry_count ?? 0) >= 10) {
        return;
      }
      safeUpdate.status = update.status;
    }
    if (typeof update.progress_percent === "number" && Number.isFinite(update.progress_percent)) {
      safeUpdate.progress_percent = Math.max(0, Math.min(100, Math.round(update.progress_percent)));
    }
    if (typeof update.platform_video_id === "string") {
      safeUpdate.platform_video_id = update.platform_video_id.slice(0, 128);
    }
    if (typeof update.platform_video_url === "string") {
      const safeUrl = sanitizeSafeHttpUrl(update.platform_video_url.slice(0, 500));
      if (safeUrl) {
        safeUpdate.platform_video_url = safeUrl;
      }
    }
    if (typeof update.error_message === "string") {
      safeUpdate.error_message = update.error_message.slice(0, 1000);
    } else if (update.error_message === null) {
      safeUpdate.error_message = null;
    }
    if (typeof update.error_code === "string") {
      safeUpdate.error_code = update.error_code.trim().slice(0, 80);
    } else if (update.error_code === null) {
      safeUpdate.error_code = null;
    }
    if (typeof update.error_stage === "string") {
      safeUpdate.error_stage = update.error_stage.trim().slice(0, 64);
    } else if (update.error_stage === null) {
      safeUpdate.error_stage = null;
    }
    if (update.error_details !== undefined) {
      safeUpdate.error_details = sanitizeErrorDetails(update.error_details);
    }
    if (safeUpdate.status === "published" || safeUpdate.status === "scheduled") {
      safeUpdate.error_message = null;
      safeUpdate.error_code = null;
      safeUpdate.error_stage = null;
      safeUpdate.error_details = null;
    }
    if (typeof update.scheduled_publish_at === "string") {
      const parsedDate = new Date(update.scheduled_publish_at);
      if (
        !Number.isNaN(parsedDate.getTime()) &&
        parsedDate.getTime() > Date.now() - 60_000
      ) {
        safeUpdate.scheduled_publish_at = parsedDate.toISOString();
      }
    }
    if (typeof update.completed_at === "string") {
      const parsedDate = new Date(update.completed_at);
      if (!Number.isNaN(parsedDate.getTime())) {
        safeUpdate.completed_at = parsedDate.toISOString();
      }
    }

    if (Object.keys(safeUpdate).length === 0) return;

    const { error } = await supabase
      .from("publish_tasks")
      .update(safeUpdate)
      .eq("id", parsedId.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Error updating publish task:", error);
    }
  } catch (err) {
    console.error("Exception updating publish task:", err);
  }
}

/**
 * Marks stale immediate uploads stuck in pending/uploading (> 1h since creation, unscheduled)
 * or processing (> 1h since start, no container_id) as failed.
 */
async function cleanupStaleUploadTasks(supabase: any, userId: string) {
  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await Promise.all([
      supabase
        .from("publish_tasks")
        .update({
          status: "failed",
          error_message: "Upload interrupted or timed out — please retry.",
          error_code: "UPLOAD_TIMEOUT",
          error_stage: "upload_cleanup",
          completed_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .in("status", ["pending", "uploading"])
        .is("scheduled_publish_at", null)
        .is("container_id", null)
        .lt("created_at", oneHourAgo),
      supabase
        .from("publish_tasks")
        .update({
          status: "failed",
          error_message: "Processing timed out — please retry.",
          error_code: "PROCESSING_TIMEOUT",
          error_stage: "upload_cleanup",
          completed_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .eq("status", "processing")
        .is("container_id", null)
        .lt("started_at", oneHourAgo),
    ]);
  } catch (err) {
    console.warn("Failed to cleanup stale upload tasks:", err);
  }
}

const PUBLISH_HISTORY_SELECT = `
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
`;

function mapPublishTaskRows(rows: any[]): PublishTaskWithDetails[] {
  return rows.map((row: any) => ({
    id: row.id,
    user_id: row.user_id,
    draft_id: row.draft_id,
    social_account_id: row.social_account_id,
    status: row.status,
    progress_percent: row.progress_percent,
    platform_video_id: row.platform_video_id,
    platform_video_url: row.platform_video_url,
    storage_path: row.storage_path ?? null,
    hosted_video_url: row.hosted_video_url ?? null,
    retry_count: row.retry_count ?? 0,
    error_message: row.error_message,
    error_code: row.error_code ?? null,
    error_stage: row.error_stage ?? null,
    error_details: row.error_details ?? null,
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
}

export interface PaginatedPublishHistory {
  tasks: PublishTaskWithDetails[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Fetches paginated publishing tasks for the current user's History view.
 */
export async function getPublishHistoryPage(options?: {
  page?: number;
  pageSize?: number;
}): Promise<PaginatedPublishHistory> {
  const rawPageSize = options?.pageSize ?? 20;
  const safePageSize = Number.isFinite(rawPageSize)
    ? Math.min(100, Math.max(1, Math.floor(rawPageSize)))
    : 20;
  const rawPage = options?.page ?? 1;
  const requestedPage = Number.isFinite(rawPage)
    ? Math.min(10000, Math.max(1, Math.floor(rawPage)))
    : 1;

  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { tasks: [], totalCount: 0, page: 1, pageSize: safePageSize, totalPages: 1 };
    }
    const { user } = auth;

    const supabase = await createClient();
    await cleanupStaleUploadTasks(supabase, user.id);

    const from = (requestedPage - 1) * safePageSize;
    const to = from + safePageSize - 1;

    const { data, count, error } = await supabase
      .from("publish_tasks")
      .select(PUBLISH_HISTORY_SELECT, { count: "exact" })
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) throw error;

    const totalCount = count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

    // If requested page exceeds available pages, clamp cleanly to last valid page
    if (totalCount > 0 && requestedPage > totalPages) {
      const clampedFrom = (totalPages - 1) * safePageSize;
      const clampedTo = clampedFrom + safePageSize - 1;
      const { data: clampedData, error: clampedErr } = await supabase
        .from("publish_tasks")
        .select(PUBLISH_HISTORY_SELECT)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .range(clampedFrom, clampedTo);

      if (clampedErr) throw clampedErr;
      return {
        tasks: mapPublishTaskRows(clampedData || []),
        totalCount,
        page: totalPages,
        pageSize: safePageSize,
        totalPages,
      };
    }

    return {
      tasks: mapPublishTaskRows(data || []),
      totalCount,
      page: requestedPage,
      pageSize: safePageSize,
      totalPages,
    };
  } catch (err) {
    console.error("Error fetching paginated publish history:", err);
    return { tasks: [], totalCount: 0, page: 1, pageSize: safePageSize, totalPages: 1 };
  }
}

/**
 * Fetches recent publishing tasks with joined channel and draft details for current user.
 */
export async function getPublishHistory(limit = 50): Promise<PublishTaskWithDetails[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];
    const { user } = auth;

    const safeLimit = Math.min(250, Math.max(1, Math.floor(limit)));
    const supabase = await createClient();
    await cleanupStaleUploadTasks(supabase, user.id);

    const { data, error } = await supabase
      .from("publish_tasks")
      .select(PUBLISH_HISTORY_SELECT)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(safeLimit);

    if (error) throw error;

    return mapPublishTaskRows(data || []);
  } catch (err) {
    console.error("Error fetching publish history:", err);
    return [];
  }
}

/**
 * Fetches overview metrics for the dashboard using effective publish/schedule status parity.
 */
export async function getPublishStats(): Promise<{
  totalPublished: number;
  totalScheduled: number;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return { totalPublished: 0, totalScheduled: 0 };
    const { user } = auth;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("publish_tasks")
      .select(`
        id,
        status,
        scheduled_publish_at,
        social_accounts ( platform ),
        video_drafts ( scheduled_publish_at )
      `)
      .eq("user_id", user.id)
      .in("status", ["published", "scheduled", "processing", "uploading", "pending"]);

    if (error) throw error;

    const nowMs = Date.now();
    let totalPublished = 0;
    let totalScheduled = 0;

    for (const row of (data || []) as any[]) {
      const account = Array.isArray(row.social_accounts)
        ? row.social_accounts[0]
        : row.social_accounts;
      const draft = Array.isArray(row.video_drafts)
        ? row.video_drafts[0]
        : row.video_drafts;

      const effectiveStatus = resolveEffectiveTaskStatus({
        status: row.status,
        platform: account?.platform,
        scheduledPublishAt: row.scheduled_publish_at || draft?.scheduled_publish_at || null,
        nowMs,
      });

      if (effectiveStatus === "published") {
        totalPublished += 1;
      } else if (effectiveStatus === "scheduled") {
        totalScheduled += 1;
      }
    }

    return {
      totalPublished,
      totalScheduled,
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
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    const parsedId = uuidSchema.safeParse(taskId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid task ID." };
    }

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:retry`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before retrying again.`,
      };
    }

    const supabase = await createClient();
    const { data: task, error: fetchErr } = await supabase
      .from("publish_tasks")
      .select("id, status, storage_path, hosted_video_url, retry_count, social_accounts(platform, is_active)")
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !task) {
      return { success: false, error: "Task not found." };
    }

    if (task.status !== "failed") {
      return { success: false, error: "Only failed scheduled tasks can be retried." };
    }

    if ((task.retry_count ?? 0) >= 10) {
      return { success: false, error: "Maximum retry limit reached for this task." };
    }

    const accountRel = task.social_accounts as
      | { platform?: string; is_active?: boolean }
      | { platform?: string; is_active?: boolean }[]
      | null
      | undefined;
    const accountInfo = Array.isArray(accountRel) ? accountRel[0] : accountRel;
    if (!accountInfo || accountInfo.platform !== "instagram" || !accountInfo.is_active) {
      return {
        success: false,
        error: "Connected Instagram account is inactive or missing. Reconnect in Channels first.",
      };
    }

    const hasValidStorage = Boolean(
      task.storage_path && validateSafeStoragePath(task.storage_path, user.id)
    );
    let hasValidHostedUrl = false;
    if (task.hosted_video_url) {
      try {
        const { normalizedUrl } = normalizeHostedVideoUrl(task.hosted_video_url);
        const parsedHost = new URL(normalizedUrl);
        await assertHostnameResolvesPublicly(parsedHost.hostname);
        hasValidHostedUrl = true;
      } catch {
        hasValidHostedUrl = false;
      }
    }

    if (!hasValidStorage && !hasValidHostedUrl) {
      return {
        success: false,
        error: "No valid backed-up storage file or Hosted URL exists for this upload. Please upload again.",
      };
    }

    if (hasValidStorage && !hasValidHostedUrl && task.storage_path) {
      const admin = createAdminClient();
      const lastSlash = task.storage_path.lastIndexOf("/");
      const folder = task.storage_path.slice(0, lastSlash);
      const fileName = task.storage_path.slice(lastSlash + 1);
      const { data: listed, error: listErr } = await admin.storage
        .from("scheduled-videos")
        .list(folder, { limit: 100, search: fileName });

      if (!listErr && (!listed || !listed.some((f) => f.name === fileName && f.id !== null))) {
        await admin
          .from("publish_tasks")
          .update({ storage_path: null })
          .eq("id", parsedId.data)
          .eq("user_id", user.id);

        return {
          success: false,
          error: "The temporary scheduled video is no longer in storage. Please upload again.",
        };
      }
    }

    const retryAt = new Date(Date.now() + 15_000).toISOString();
    const { data: updatedRows, error: updateErr } = await supabase
      .from("publish_tasks")
      .update({
        status: "scheduled",
        container_id: null,
        retry_count: (task.retry_count ?? 0) + 1,
        next_retry_at: null,
        scheduled_publish_at: retryAt,
        error_message: null,
        error_code: null,
        error_stage: null,
        error_details: null,
      })
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .eq("status", "failed")
      .select("id");

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Task state changed concurrently." };
    }

    revalidatePath("/history");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Retry failed" };
  }
}
