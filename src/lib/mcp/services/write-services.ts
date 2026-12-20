import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import {
  sanitizeSafeHttpUrl,
  sanitizeSafeHttpsUrl,
} from "@/lib/storage/hosted-url";
import {
  inferPlatformErrorCode,
  redactSecretText,
  sanitizeErrorDetails,
} from "@/lib/utils/error-sanitizer";
import { sanitizeYouTubeTags } from "@/lib/utils/tags";
import { uuidSchema, youtubePlaylistIdSchema } from "@/lib/validation/schemas";
import type { BatchDraftPayload, Platform, PrivacyStatus } from "@/types/database";

const SAFE_DRAFT_COLUMNS =
  "id, batch_id, draft_type, batch_payload, title, description, tags, category_id, privacy_status, made_for_kids, scheduled_publish_at, thumbnail_url, original_filename, file_size_bytes, created_at, updated_at";

const SAFE_ERROR_REPORT_COLUMNS =
  "id, report_type, task_id, platform, channel_name, route, error_code, title, error_summary, user_note, status, created_at, updated_at";

const DISPATCHED_TASK_STATUSES = new Set([
  "published",
  "scheduled",
  "uploading",
  "processing",
]);

function getTrustedAppOrigin(): string {
  return resolveTrustedRequestOrigin({ get: () => null });
}

function formatDraftOutput(row: Record<string, unknown>) {
  const origin = getTrustedAppOrigin();
  const id = String(row.id || "");
  const batchPayload = row.batch_payload as BatchDraftPayload | null | undefined;
  return {
    id,
    draftType: (row.draft_type as "single" | "batch") || "single",
    title: String(row.title || ""),
    description: String(row.description || ""),
    tags: Array.isArray(row.tags) ? row.tags : [],
    categoryId: String(row.category_id || "22"),
    privacyStatus: (row.privacy_status as PrivacyStatus) || "public",
    madeForKids: Boolean(row.made_for_kids),
    scheduledPublishAt: (row.scheduled_publish_at as string | null) ?? null,
    originalFilename: (row.original_filename as string | null) ?? null,
    fileSizeBytes: (row.file_size_bytes as number | null) ?? null,
    batchItemCount: Array.isArray(batchPayload?.items)
      ? batchPayload.items.length
      : undefined,
    handoffUrl: `${origin}/upload?draft=${encodeURIComponent(id)}`,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Creates a single-video draft owned strictly by `userId`.
 */
export async function createVideoDraftForUser(
  userId: string,
  input: {
    title: string;
    description?: string;
    tags?: string[];
    categoryId?: string;
    privacyStatus?: PrivacyStatus;
    madeForKids?: boolean;
    scheduledPublishAt?: string | null;
    thumbnailUrl?: string | null;
    originalFilename?: string | null;
    fileSizeBytes?: number | null;
  }
) {
  const admin = createAdminClient();
  const sanitizedTags = sanitizeYouTubeTags(input.tags || [], 490, 50);
  const now = new Date().toISOString();

  const { data, error } = await admin
    .from("video_drafts")
    .insert({
      user_id: userId,
      draft_type: "single",
      batch_payload: null,
      title: input.title.trim().slice(0, 150),
      description: (input.description || "").slice(0, 5000),
      tags: sanitizedTags,
      category_id: input.categoryId || "22",
      privacy_status: input.privacyStatus || "public",
      made_for_kids: Boolean(input.madeForKids),
      scheduled_publish_at: input.scheduledPublishAt || null,
      thumbnail_url: sanitizeSafeHttpUrl(input.thumbnailUrl),
      original_filename: input.originalFilename?.slice(0, 255) || null,
      file_size_bytes: input.fileSizeBytes ?? null,
      updated_at: now,
    })
    .select(SAFE_DRAFT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to create video draft.");
  }

  return formatDraftOutput(data as unknown as Record<string, unknown>);
}

/**
 * Updates an un-dispatched draft owned strictly by `userId`.
 * Rejects edits when any linked publish_task is published, scheduled, uploading, or processing.
 */
export async function updateVideoDraftForUser(
  userId: string,
  input: {
    draftId: string;
    title?: string;
    description?: string;
    tags?: string[];
    categoryId?: string;
    privacyStatus?: PrivacyStatus;
    madeForKids?: boolean;
    scheduledPublishAt?: string | null;
    thumbnailUrl?: string | null;
    originalFilename?: string | null;
    fileSizeBytes?: number | null;
  }
) {
  const admin = createAdminClient();

  const { data: existing, error: fetchErr } = await admin
    .from("video_drafts")
    .select("id, draft_type, publish_tasks(status)")
    .eq("id", input.draftId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error("Draft not found or access denied.");
  }

  const linkedTasks = Array.isArray(existing.publish_tasks)
    ? (existing.publish_tasks as Array<{ status: string }>)
    : [];
  if (linkedTasks.some((t) => DISPATCHED_TASK_STATUSES.has(t.status))) {
    throw new Error(
      "Cannot edit a draft that is already scheduled, uploading, processing, or published. Use update_scheduled_metadata or reschedule_drop instead."
    );
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (input.title !== undefined) patch.title = input.title.trim().slice(0, 150);
  if (input.description !== undefined) patch.description = input.description.slice(0, 5000);
  if (input.tags !== undefined) {
    patch.tags = sanitizeYouTubeTags(input.tags, 490, 50);
  }
  if (input.categoryId !== undefined) patch.category_id = input.categoryId;
  if (input.privacyStatus !== undefined) patch.privacy_status = input.privacyStatus;
  if (input.madeForKids !== undefined) patch.made_for_kids = input.madeForKids;
  if (input.scheduledPublishAt !== undefined) {
    patch.scheduled_publish_at = input.scheduledPublishAt;
  }
  if (input.thumbnailUrl !== undefined) {
    patch.thumbnail_url = sanitizeSafeHttpUrl(input.thumbnailUrl);
  }
  if (input.originalFilename !== undefined) {
    patch.original_filename = input.originalFilename?.slice(0, 255) || null;
  }
  if (input.fileSizeBytes !== undefined) {
    patch.file_size_bytes = input.fileSizeBytes;
  }

  const { data, error } = await admin
    .from("video_drafts")
    .update(patch)
    .eq("id", input.draftId)
    .eq("user_id", userId)
    .select(SAFE_DRAFT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to update video draft.");
  }

  return formatDraftOutput(data as unknown as Record<string, unknown>);
}

/**
 * Deletes an un-dispatched draft owned strictly by `userId`.
 * Rejects deletion if any non-cancelled publish_task references it (preserves History titles).
 */
export async function deleteVideoDraftForUser(userId: string, draftId: string) {
  const admin = createAdminClient();

  const { data: existing, error: fetchErr } = await admin
    .from("video_drafts")
    .select("id, title, publish_tasks(status)")
    .eq("id", draftId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error("Draft not found or access denied.");
  }

  const linkedTasks = Array.isArray(existing.publish_tasks)
    ? (existing.publish_tasks as Array<{ status: string }>)
    : [];
  const hasBlockingTask = linkedTasks.some((t) => t.status !== "cancelled");
  if (hasBlockingTask) {
    throw new Error(
      "Cannot delete this draft because it is linked to active, failed, or published tasks (deleting it would remove titles from Publish History)."
    );
  }

  const { error: delErr } = await admin
    .from("video_drafts")
    .delete()
    .eq("id", draftId)
    .eq("user_id", userId);

  if (delErr) {
    throw new Error(delErr.message || "Failed to delete draft.");
  }

  return {
    deleted: true,
    draftId,
    title: String(existing.title || ""),
  };
}

/**
 * Creates one unified bulk-upload planning draft (`draft_type = 'batch'`).
 * Verifies every `selectedChannelId` belongs strictly to `userId`.
 */
export async function createBatchDraftForUser(
  userId: string,
  input: {
    title: string;
    description?: string;
    tags?: string[];
    categoryId?: string;
    privacyStatus?: PrivacyStatus;
    startDateTime: string;
    intervalPreset: "4h" | "8h" | "12h" | "24h" | "48h" | "weekly";
    selectedChannelIds: string[];
    youtubePlaylistByChannel?: Record<string, string>;
    items: Array<{
      title: string;
      filename: string;
      fileSizeBytes: number;
      hook?: string;
      customDescription?: string;
      customTags?: string[];
      hostedVideoUrl?: string;
      scheduledAt: string;
      isCustomTime?: boolean;
    }>;
  }
) {
  const admin = createAdminClient();
  const uniqueChannelIds = Array.from(new Set(input.selectedChannelIds));

  if (uniqueChannelIds.length > 0) {
    const { data: ownedChannels, error: chErr } = await admin
      .from("social_accounts")
      .select("id")
      .eq("user_id", userId)
      .in("id", uniqueChannelIds);

    if (
      chErr ||
      !ownedChannels ||
      ownedChannels.length !== uniqueChannelIds.length
    ) {
      throw new Error(
        "One or more selectedChannelIds are invalid or do not belong to your account."
      );
    }
  }

  const safePlaylistMap: Record<string, string> = {};
  const ownedSet = new Set(uniqueChannelIds);
  for (const [channelId, playlistId] of Object.entries(
    input.youtubePlaylistByChannel || {}
  )) {
    if (
      uuidSchema.safeParse(channelId).success &&
      ownedSet.has(channelId) &&
      youtubePlaylistIdSchema.safeParse(playlistId).success
    ) {
      safePlaylistMap[channelId] = playlistId;
    }
  }

  const sanitizedTags = sanitizeYouTubeTags(input.tags || [], 490, 50);
  const sanitizedItems = input.items.map((item) => ({
    title: item.title.trim().slice(0, 150),
    filename: item.filename.trim().slice(0, 255),
    fileSizeBytes: Math.max(0, Math.round(item.fileSizeBytes)),
    hook: item.hook?.slice(0, 300),
    customDescription: item.customDescription?.slice(0, 5000),
    customTags: item.customTags
      ? sanitizeYouTubeTags(item.customTags, 490, 50)
      : undefined,
    hostedVideoUrl: sanitizeSafeHttpsUrl(item.hostedVideoUrl) || undefined,
    scheduledAt: item.scheduledAt,
    isCustomTime: item.isCustomTime,
  }));

  const batchPayload: BatchDraftPayload = {
    startDateTime: input.startDateTime,
    intervalPreset: input.intervalPreset,
    batchDefaults: {
      descriptionTemplate: (input.description || "").slice(0, 5000),
      defaultTags: sanitizedTags,
      privacyStatus: input.privacyStatus || "public",
      categoryId: input.categoryId || "22",
    },
    selectedChannelIds: uniqueChannelIds,
    youtubePlaylistByChannel: safePlaylistMap,
    items: sanitizedItems,
  };

  const firstScheduledAt = sanitizedItems[0]?.scheduledAt || null;
  const totalBytes = sanitizedItems.reduce((sum, i) => sum + i.fileSizeBytes, 0);

  const { data, error } = await admin
    .from("video_drafts")
    .insert({
      user_id: userId,
      draft_type: "batch",
      batch_payload: batchPayload,
      title: input.title.trim().slice(0, 150),
      description: (input.description || "").slice(0, 5000),
      tags: sanitizedTags,
      category_id: input.categoryId || "22",
      privacy_status: input.privacyStatus || "public",
      made_for_kids: false,
      scheduled_publish_at: firstScheduledAt,
      thumbnail_url: null,
      original_filename: `${sanitizedItems.length} videos`,
      file_size_bytes: totalBytes,
      updated_at: new Date().toISOString(),
    })
    .select(SAFE_DRAFT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to create batch draft.");
  }

  return formatDraftOutput(data as unknown as Record<string, unknown>);
}

/**
 * Submits a Bug Report or Feature Request owned strictly by `userId`.
 * IMPORTANT: omits `status` on insert so Postgres applies `DEFAULT 'open'`,
 * matching live column-level grants on `public.error_reports`.
 */
export async function submitFeedbackReportForUser(
  userId: string,
  input: {
    reportType: "bug" | "feature";
    taskId?: string | null;
    platform?: Platform | null;
    channelName?: string | null;
    route?: string | null;
    errorCode?: string | null;
    title: string;
    errorSummary?: string | null;
    userNote: string;
    diagnosticPayload?: Record<string, unknown> | null;
  }
) {
  const rl = await checkRateLimit(
    RATE_LIMITS.ERROR_REPORT_SUBMIT,
    `user:${userId}:error_report`
  );
  if (!rl.allowed) {
    throw new Error(
      `Feedback rate limit reached. Please wait ${rl.retryAfterSeconds}s before submitting another report.`
    );
  }

  const admin = createAdminClient();
  let verifiedTaskDetails: Record<string, unknown> | null = null;
  let verifiedPlatform: Platform | null = input.platform ?? null;
  let verifiedChannelName: string | null = input.channelName?.trim().slice(0, 160) || null;
  let verifiedErrorCode: string | null = input.errorCode?.trim().slice(0, 80) || null;

  if (input.taskId) {
    const { data: taskRow, error: taskErr } = await admin
      .from("publish_tasks")
      .select(
        `
        id,
        status,
        error_message,
        error_code,
        error_stage,
        error_details,
        retry_count,
        scheduled_publish_at,
        social_accounts ( account_name, platform )
      `
      )
      .eq("id", input.taskId)
      .eq("user_id", userId)
      .maybeSingle();

    if (taskErr || !taskRow) {
      throw new Error(
        "Referenced publishing task was not found or belongs to another account."
      );
    }

    const acc = Array.isArray(taskRow.social_accounts)
      ? taskRow.social_accounts[0]
      : taskRow.social_accounts;

    if (!verifiedPlatform && acc && (acc as { platform?: string }).platform) {
      verifiedPlatform = (acc as { platform: Platform }).platform;
    }
    if (!verifiedChannelName && acc && (acc as { account_name?: string }).account_name) {
      verifiedChannelName = (acc as { account_name: string }).account_name;
    }
    if (!verifiedErrorCode && taskRow.error_code) {
      verifiedErrorCode = taskRow.error_code;
    }

    verifiedTaskDetails = sanitizeErrorDetails({
      ...(typeof taskRow.error_details === "object" && taskRow.error_details
        ? (taskRow.error_details as Record<string, unknown>)
        : {}),
      task_status: taskRow.status,
      error_stage: taskRow.error_stage,
      retry_count: taskRow.retry_count ?? 0,
      scheduled_publish_at: taskRow.scheduled_publish_at,
      raw_task_error: taskRow.error_message,
    });
  }

  const sanitizedClientDiag = sanitizeErrorDetails(
    (input.diagnosticPayload as Record<string, unknown>) || {}
  );
  const combinedPayload =
    sanitizeErrorDetails({
      ...(sanitizedClientDiag || {}),
      ...(verifiedTaskDetails || {}),
      submitted_via: "mcp",
      submitted_at: new Date().toISOString(),
      report_type: input.reportType,
    }) || {};

  const finalErrorSummary =
    input.reportType === "bug"
      ? redactSecretText(input.errorSummary, 2000)
      : null;
  const finalUserNote =
    redactSecretText(input.userNote, 4000) || input.userNote.trim();

  if (
    input.reportType === "bug" &&
    !verifiedErrorCode &&
    finalErrorSummary &&
    verifiedPlatform
  ) {
    verifiedErrorCode = inferPlatformErrorCode(verifiedPlatform, finalErrorSummary);
  }

  // Explicitly omit `status` so Postgres applies DEFAULT 'open'
  const { data: inserted, error: insertErr } = await admin
    .from("error_reports")
    .insert({
      user_id: userId,
      report_type: input.reportType,
      task_id: input.taskId ?? null,
      platform: verifiedPlatform,
      channel_name: verifiedChannelName,
      route: input.route?.trim().slice(0, 160) || "/feedback",
      error_code: input.reportType === "bug" ? verifiedErrorCode : null,
      title: input.title.trim().slice(0, 160),
      error_summary: finalErrorSummary,
      user_note: finalUserNote,
      diagnostic_payload: combinedPayload,
    })
    .select(SAFE_ERROR_REPORT_COLUMNS)
    .single();

  if (insertErr || !inserted) {
    throw new Error(insertErr?.message || "Failed to submit feedback report.");
  }

  return {
    id: inserted.id,
    reportType: inserted.report_type,
    taskId: inserted.task_id,
    platform: inserted.platform,
    channelName: inserted.channel_name,
    errorCode: inserted.error_code,
    title: inserted.title,
    status: inserted.status,
    createdAt: inserted.created_at,
  };
}
