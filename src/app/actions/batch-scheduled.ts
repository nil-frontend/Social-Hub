"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { getValidMetaToken } from "@/lib/meta/token-manager";
import { cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import {
  formatFacebookPayload,
  formatInstagramPayload,
} from "@/lib/ai/metadata-transformer";
import { sanitizeYouTubeTags } from "@/lib/utils/tags";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import { redactSecretText } from "@/lib/utils/error-sanitizer";
import { parseBody, uuidSchema } from "@/lib/validation/schemas";
import {
  cancelScheduledDropAction,
  rescheduleDropAction,
} from "@/app/actions/calendar";
import type { Platform, PrivacyStatus } from "@/types/database";
import type {
  ScheduledBatchGroup,
  ScheduledBatchItem,
  ScheduledBatchTaskInfo,
} from "@/types/batch-scheduled";

const LEGACY_BATCH_MAX_GAP_MS = 4 * 60 * 1000; // 4 minutes between consecutive uploads in a sequential batch
const MAX_DRAFTS_SCAN = 250;

const updateMetadataSchema = z.object({
  draftId: uuidSchema,
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(150, "Title cannot exceed 150 characters."),
  description: z.string().max(5000, "Description cannot exceed 5,000 characters.").default(""),
  tags: z
    .array(z.string().trim().max(60))
    .max(50, "Maximum 50 tags allowed.")
    .default([]),
  categoryId: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, "Invalid YouTube category ID.")
    .optional()
    .default("22"),
});

const batchRescheduleItemSchema = z.object({
  draftId: uuidSchema,
  scheduledPublishAt: z.string().datetime({ offset: true }),
});

const batchRescheduleSchema = z.object({
  items: z
    .array(batchRescheduleItemSchema)
    .min(1, "No items provided to reschedule.")
    .max(25, "Cannot reschedule more than 25 videos at once."),
});

interface RawDraftWithTasks {
  id: string;
  user_id: string;
  batch_id: string | null;
  draft_type: string | null;
  title: string;
  description: string | null;
  tags: string[] | null;
  category_id: string | null;
  privacy_status: string | null;
  original_filename: string | null;
  scheduled_publish_at: string | null;
  created_at: string;
  publish_tasks: Array<{
    id: string;
    social_account_id: string;
    status: string;
    platform_video_id: string | null;
    platform_video_url: string | null;
    storage_path: string | null;
    hosted_video_url: string | null;
    scheduled_publish_at: string | null;
    retry_count: number | null;
    error_message: string | null;
    error_code: string | null;
    error_stage: string | null;
    social_accounts:
      | {
          id: string;
          account_name: string;
          account_avatar_url: string | null;
          platform: string;
        }
      | Array<{
          id: string;
          account_name: string;
          account_avatar_url: string | null;
          platform: string;
        }>
      | null;
  }> | null;
}

function isValidBatchKey(key: string): boolean {
  if (uuidSchema.safeParse(key).success) return true;
  if (key.startsWith("legacy-")) {
    return uuidSchema.safeParse(key.slice("legacy-".length)).success;
  }
  return false;
}

function buildItemInfo(draft: RawDraftWithTasks, nowMs: number): ScheduledBatchItem | null {
  const rawTasks = (draft.publish_tasks || []).filter((t) => t.status !== "cancelled");
  if (rawTasks.length === 0) return null;

  const tasks: ScheduledBatchTaskInfo[] = rawTasks.map((task) => {
    const accRel = Array.isArray(task.social_accounts)
      ? task.social_accounts[0]
      : task.social_accounts;
    const platform = ((accRel?.platform as Platform) || "youtube") as Platform;
    const effectiveScheduledAt = task.scheduled_publish_at || draft.scheduled_publish_at || null;
    const effectiveStatus = resolveEffectiveTaskStatus({
      status: task.status,
      platform,
      scheduledPublishAt: effectiveScheduledAt,
      nowMs,
    });

    const isLive = effectiveStatus === "published";
    const isInFlight =
      task.status === "uploading" ||
      effectiveStatus === "processing" ||
      effectiveStatus === "pending";
    const isFailed = effectiveStatus === "failed";
    const isScheduled = effectiveStatus === "scheduled";
    const hasMediaBackup = Boolean(task.storage_path || task.hosted_video_url);
    const retryCount = task.retry_count ?? 0;

    const canEditMetadata =
      (platform === "youtube" || platform === "facebook")
        ? !isLive && !isInFlight && Boolean(task.platform_video_id)
        : isScheduled || (isFailed && hasMediaBackup);

    const canEditThumbnail =
      platform === "youtube" && !isLive && !isInFlight && Boolean(task.platform_video_id);

    const canReschedule =
      isScheduled ||
      (isFailed && platform === "instagram" && retryCount < 10 && hasMediaBackup);

    const canCancel = isScheduled || (isFailed && platform === "instagram");

    const watchUrl = sanitizeSafeHttpUrl(
      task.platform_video_url ||
        (task.platform_video_id && platform === "youtube"
          ? `https://youtu.be/${encodeURIComponent(task.platform_video_id)}`
          : null)
    );

    return {
      taskId: task.id,
      socialAccountId: task.social_account_id,
      platform,
      channelName: accRel?.account_name || "Connected Channel",
      channelAvatarUrl: accRel?.account_avatar_url || null,
      status: effectiveStatus,
      rawStatus: task.status,
      scheduledPublishAt: effectiveScheduledAt,
      platformVideoId: task.platform_video_id,
      platformVideoUrl: watchUrl,
      errorMessage: redactSecretText(task.error_message, 500),
      errorCode: task.error_code,
      errorStage: task.error_stage,
      retryCount,
      hasMediaBackup,
      isLive,
      isInFlight,
      canEditMetadata,
      canEditThumbnail,
      canReschedule,
      canCancel,
    };
  });

  const hasLivePlatform = tasks.some((t) => t.isLive);
  const hasInFlightPlatform = tasks.some((t) => t.isInFlight);
  const hasScheduled = tasks.some((t) => t.status === "scheduled");
  const hasFailed = tasks.some((t) => t.status === "failed");
  const isEditable = tasks.some((t) => t.canEditMetadata || t.canReschedule);
  const ytEditable = tasks.find((t) => t.canEditThumbnail && t.platformVideoId);

  let itemStatus: ScheduledBatchItem["status"] = "scheduled";
  if (tasks.every((t) => t.isLive)) itemStatus = "live";
  else if (hasInFlightPlatform) itemStatus = "processing";
  else if (hasLivePlatform && (hasScheduled || hasFailed)) itemStatus = "partial_live";
  else if (hasFailed && !hasScheduled) itemStatus = "failed";
  else if (hasFailed && hasScheduled) itemStatus = "mixed";
  else itemStatus = "scheduled";

  const earliestTaskSchedule =
    tasks
      .map((t) => t.scheduledPublishAt)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0] ||
    draft.scheduled_publish_at;

  return {
    draftId: draft.id,
    title: draft.title || "Untitled Video",
    description: draft.description || "",
    tags: Array.isArray(draft.tags) ? draft.tags : [],
    categoryId: draft.category_id || "22",
    privacyStatus: (draft.privacy_status as PrivacyStatus) || "public",
    originalFilename: draft.original_filename || null,
    scheduledPublishAt: earliestTaskSchedule || null,
    createdAt: draft.created_at,
    tasks,
    status: itemStatus,
    isEditable,
    hasEditableYouTube: Boolean(ytEditable),
    editableYouTubeTask: ytEditable
      ? {
          taskId: ytEditable.taskId,
          socialAccountId: ytEditable.socialAccountId,
          videoId: ytEditable.platformVideoId!,
          channelName: ytEditable.channelName,
        }
      : null,
    hasLivePlatform,
    hasInFlightPlatform,
    canReschedule: tasks.some((t) => t.canReschedule),
  };
}

function buildGroup(
  batchKey: string,
  isLegacyGrouped: boolean,
  rawDrafts: RawDraftWithTasks[],
  nowMs: number
): ScheduledBatchGroup | null {
  const items = rawDrafts
    .map((d) => buildItemInfo(d, nowMs))
    .filter((i): i is ScheduledBatchItem => i !== null);

  if (items.length === 0) return null;

  // Sort videos chronologically inside batch by scheduled publish time (fallback: created_at)
  items.sort((a, b) => {
    const aMs = new Date(a.scheduledPublishAt || a.createdAt).getTime();
    const bMs = new Date(b.scheduledPublishAt || b.createdAt).getTime();
    return aMs - bMs;
  });

  const channelMap = new Map<
    string,
    { id: string; name: string; platform: Platform; avatarUrl: string | null }
  >();
  for (const item of items) {
    for (const task of item.tasks) {
      if (!channelMap.has(task.socialAccountId)) {
        channelMap.set(task.socialAccountId, {
          id: task.socialAccountId,
          name: task.channelName,
          platform: task.platform,
          avatarUrl: task.channelAvatarUrl,
        });
      }
    }
  }

  const schedTimes = items
    .map((i) => i.scheduledPublishAt)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  const firstTitle = items[0].title;
  const summaryTitle =
    items.length === 1 ? firstTitle : `${firstTitle} (+${items.length - 1} more)`;

  const createdTimes = rawDrafts
    .map((d) => d.created_at)
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  return {
    batchKey,
    isLegacyGrouped,
    title: summaryTitle,
    createdAt: createdTimes[0],
    firstScheduledAt: schedTimes[0] || null,
    lastScheduledAt: schedTimes[schedTimes.length - 1] || null,
    totalVideos: items.length,
    scheduledCount: items.filter((i) => i.tasks.some((t) => t.status === "scheduled")).length,
    liveCount: items.filter((i) => i.status === "live").length,
    partialLiveCount: items.filter((i) => i.status === "partial_live").length,
    failedCount: items.filter((i) => i.tasks.some((t) => t.status === "failed")).length,
    processingCount: items.filter((i) => i.hasInFlightPlatform).length,
    editableCount: items.filter((i) => i.isEditable).length,
    scheduledTaskCount: items.reduce(
      (sum, i) => sum + i.tasks.filter((t) => t.status === "scheduled").length,
      0
    ),
    liveTaskCount: items.reduce(
      (sum, i) => sum + i.tasks.filter((t) => t.isLive).length,
      0
    ),
    failedTaskCount: items.reduce(
      (sum, i) => sum + i.tasks.filter((t) => t.status === "failed").length,
      0
    ),
    inFlightTaskCount: items.reduce(
      (sum, i) => sum + i.tasks.filter((t) => t.isInFlight).length,
      0
    ),
    channels: Array.from(channelMap.values()),
    items,
  };
}

/**
 * Fetches all bulk scheduled upload batches for the authenticated user.
 * Groups explicit `batch_id` uploads deterministically, and groups legacy pre-batch_id
 * sequential uploads (2+ videos dispatched to the exact same channels within 4 min gaps).
 */
export async function getScheduledBatchesAction(): Promise<ScheduledBatchGroup[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];
    const { user } = auth;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("video_drafts")
      .select(`
        id,
        user_id,
        batch_id,
        draft_type,
        title,
        description,
        tags,
        category_id,
        privacy_status,
        original_filename,
        scheduled_publish_at,
        created_at,
        publish_tasks (
          id,
          social_account_id,
          status,
          platform_video_id,
          platform_video_url,
          storage_path,
          hosted_video_url,
          scheduled_publish_at,
          retry_count,
          error_message,
          error_code,
          error_stage,
          social_accounts (
            id,
            account_name,
            account_avatar_url,
            platform
          )
        )
      `)
      .eq("user_id", user.id)
      .not("scheduled_publish_at", "is", null)
      .order("created_at", { ascending: false })
      .limit(MAX_DRAFTS_SCAN);

    if (error) {
      console.error("[BatchScheduled] Failed loading scheduled batches:", error);
      return [];
    }

    const drafts = ((data || []) as RawDraftWithTasks[]).filter(
      (d) =>
        d.draft_type !== "batch" &&
        Array.isArray(d.publish_tasks) &&
        d.publish_tasks.some((t) => t.status !== "cancelled")
    );

    const nowMs = Date.now();
    const explicitBuckets = new Map<string, RawDraftWithTasks[]>();
    const legacyCandidates: RawDraftWithTasks[] = [];

    for (const draft of drafts) {
      if (draft.batch_id) {
        const list = explicitBuckets.get(draft.batch_id) || [];
        list.push(draft);
        explicitBuckets.set(draft.batch_id, list);
      } else {
        legacyCandidates.push(draft);
      }
    }

    const groups: ScheduledBatchGroup[] = [];

    for (const [batchId, list] of explicitBuckets.entries()) {
      const group = buildGroup(batchId, false, list, nowMs);
      if (group) groups.push(group);
    }

    // Legacy heuristic clustering: sort ascending by created_at and group consecutive drafts
    // targeting the exact same channel set within LEGACY_BATCH_MAX_GAP_MS.
    legacyCandidates.sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );

    const channelSignature = (d: RawDraftWithTasks) =>
      Array.from(
        new Set(
          (d.publish_tasks || [])
            .filter((t) => t.status !== "cancelled")
            .map((t) => t.social_account_id)
        )
      )
        .sort()
        .join("|");

    let currentCluster: RawDraftWithTasks[] = [];
    let currentSig = "";

    const flushCluster = () => {
      if (currentCluster.length >= 2) {
        const legacyKey = `legacy-${currentCluster[0].id}`;
        const group = buildGroup(legacyKey, true, currentCluster, nowMs);
        if (group) groups.push(group);
      }
      currentCluster = [];
      currentSig = "";
    };

    for (const draft of legacyCandidates) {
      const sig = channelSignature(draft);
      if (!sig) continue;

      if (currentCluster.length === 0) {
        currentCluster = [draft];
        currentSig = sig;
        continue;
      }

      const prev = currentCluster[currentCluster.length - 1];
      const gapMs =
        new Date(draft.created_at).getTime() - new Date(prev.created_at).getTime();

      if (sig === currentSig && gapMs >= 0 && gapMs <= LEGACY_BATCH_MAX_GAP_MS) {
        currentCluster.push(draft);
      } else {
        flushCluster();
        currentCluster = [draft];
        currentSig = sig;
      }
    }
    flushCluster();

    // Sort batches newest first
    groups.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return groups;
  } catch (err) {
    console.error("[BatchScheduled] Exception loading scheduled batches:", err);
    return [];
  }
}

/**
 * Loads one specific bulk scheduled upload batch owned by the authenticated user.
 */
export async function getScheduledBatchByKeyAction(
  batchKey: string
): Promise<ScheduledBatchGroup | null> {
  if (!batchKey || !isValidBatchKey(batchKey)) return null;
  const groups = await getScheduledBatchesAction();
  return groups.find((g) => g.batchKey === batchKey) || null;
}

/**
 * Updates metadata (title, description, tags, category) on a scheduled, not-yet-live video
 * across YouTube (`videos.update`), Facebook (`POST /{video_id}`), and queued Instagram tasks.
 * Never mutates already-live or currently-publishing tasks.
 */
export async function updateScheduledVideoMetadataAction(input: {
  draftId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId?: string;
}): Promise<{
  success: boolean;
  updatedChannels: string[];
  warnings: string[];
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return {
        success: false,
        updatedChannels: [],
        warnings: [],
        error: auth.error,
      };
    }
    const { user } = auth;

    const rl = await checkRateLimit(
      RATE_LIMITS.DRAFT_MUTATION,
      `user:${user.id}:batch_meta_edit`
    );
    if (!rl.allowed) {
      return {
        success: false,
        updatedChannels: [],
        warnings: [],
        error: `Too many updates. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = parseBody(updateMetadataSchema, input);
    if (!parsed.success) {
      return {
        success: false,
        updatedChannels: [],
        warnings: [],
        error: parsed.error,
      };
    }

    const clean = parsed.data;
    const sanitizedTags = sanitizeYouTubeTags(clean.tags, 490, 50);
    const supabase = await createClient();

    const { data: draft, error: draftErr } = await supabase
      .from("video_drafts")
      .select("id, category_id, scheduled_publish_at")
      .eq("id", clean.draftId)
      .eq("user_id", user.id)
      .single();

    if (draftErr || !draft) {
      return {
        success: false,
        updatedChannels: [],
        warnings: [],
        error: "Scheduled video not found or access denied.",
      };
    }

    const { data: tasks, error: tasksErr } = await supabase
      .from("publish_tasks")
      .select(`
        id,
        status,
        social_account_id,
        platform_video_id,
        storage_path,
        hosted_video_url,
        scheduled_publish_at,
        social_accounts (
          platform,
          account_name,
          is_active
        )
      `)
      .eq("draft_id", clean.draftId)
      .eq("user_id", user.id)
      .neq("status", "cancelled");

    if (tasksErr) {
      return {
        success: false,
        updatedChannels: [],
        warnings: [],
        error: tasksErr.message,
      };
    }

    const nowMs = Date.now();
    const activeTasks = tasks || [];
    const updatedChannels: string[] = [];
    const warnings: string[] = [];
    let anyEditable = false;

    for (const task of activeTasks) {
      const accRel = Array.isArray(task.social_accounts)
        ? task.social_accounts[0]
        : task.social_accounts;
      const platform = (accRel?.platform as Platform) || "youtube";
      const channelName = accRel?.account_name || "Connected Channel";
      const effectiveScheduledAt = task.scheduled_publish_at || draft.scheduled_publish_at;
      const effectiveStatus = resolveEffectiveTaskStatus({
        status: task.status,
        platform,
        scheduledPublishAt: effectiveScheduledAt,
        nowMs,
      });

      if (effectiveStatus === "published") {
        warnings.push(`${channelName}: Already live — skipped remote metadata edit.`);
        continue;
      }
      if (
        task.status === "uploading" ||
        effectiveStatus === "processing" ||
        effectiveStatus === "pending"
      ) {
        warnings.push(`${channelName}: Publishing in progress — skipped metadata edit.`);
        continue;
      }

      if (platform === "youtube") {
        if (!task.platform_video_id) {
          warnings.push(`${channelName}: No YouTube video ID available to update.`);
          continue;
        }
        anyEditable = true;
        try {
          const ytToken = await getValidAccessToken(task.social_account_id, user.id);

          const getRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(
              task.platform_video_id
            )}`,
            {
              headers: { Authorization: `Bearer ${ytToken}` },
              signal: AbortSignal.timeout(15_000),
            }
          );
          const getJson = await getRes.json().catch(() => ({}));
          if (!getRes.ok || !getJson?.items?.[0]?.snippet) {
            warnings.push(
              `YouTube (${channelName}): ${
                getJson?.error?.message || "Could not read video snippet."
              }`
            );
            continue;
          }

          const existingSnippet = getJson.items[0].snippet as Record<string, unknown>;
          // YouTube rejects angle brackets (< / >) inside title and description.
          // Pass only writable snippet fields (avoid sending read-only fields back).
          const ytTitle = clean.title.replace(/[<>]/g, "").trim().slice(0, 100);
          const ytDesc = clean.description.replace(/[<>]/g, "").slice(0, 5000);
          const writableSnippet: Record<string, unknown> = {
            title: ytTitle || String(existingSnippet.title || "").slice(0, 100),
            description: ytDesc,
            tags: sanitizedTags,
            categoryId:
              clean.categoryId ||
              String(existingSnippet.categoryId || draft.category_id || "22"),
          };
          if (typeof existingSnippet.defaultLanguage === "string") {
            writableSnippet.defaultLanguage = existingSnippet.defaultLanguage;
          }
          if (typeof existingSnippet.defaultAudioLanguage === "string") {
            writableSnippet.defaultAudioLanguage = existingSnippet.defaultAudioLanguage;
          }

          const putRes = await fetch(
            "https://www.googleapis.com/youtube/v3/videos?part=snippet",
            {
              method: "PUT",
              headers: {
                Authorization: `Bearer ${ytToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                id: task.platform_video_id,
                snippet: writableSnippet,
              }),
              signal: AbortSignal.timeout(15_000),
            }
          );

          if (!putRes.ok) {
            const errJson = await putRes.json().catch(() => ({}));
            const rawDetail = String(errJson?.error?.message || "");
            const isScopeErr =
              putRes.status === 403 &&
              /insufficient|scope|permission/i.test(rawDetail);
            warnings.push(
              isScopeErr
                ? `YouTube (${channelName}): Insufficient edit permission. Reconnect this channel in Channels.`
                : `YouTube (${channelName}): ${
                    redactSecretText(rawDetail, 180) || "Metadata update failed."
                  }`
            );
            continue;
          }

          updatedChannels.push(`YouTube (${channelName})`);
        } catch (err: unknown) {
          warnings.push(
            `YouTube (${channelName}): ${
              err instanceof Error ? redactSecretText(err.message, 180) : "Update failed."
            }`
          );
        }
      } else if (platform === "facebook") {
        if (!task.platform_video_id) {
          warnings.push(`${channelName}: No Facebook video ID available to update.`);
          continue;
        }
        anyEditable = true;
        try {
          const { accessToken } = await getValidMetaToken(
            task.social_account_id,
            "facebook",
            user.id
          );
          const fbPayload = formatFacebookPayload({
            title: clean.title,
            description: clean.description,
            tags: sanitizedTags,
          });
          const fbRes = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(task.platform_video_id)}`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                title: fbPayload.title,
                description: fbPayload.description,
              }),
              signal: AbortSignal.timeout(15_000),
            }
          );

          if (!fbRes.ok) {
            const errJson = await fbRes.json().catch(() => ({}));
            warnings.push(
              `Facebook (${channelName}): ${
                redactSecretText(errJson?.error?.message, 180) ||
                "Could not update video metadata on Meta."
              }`
            );
            continue;
          }

          updatedChannels.push(`Facebook (${channelName})`);
        } catch (err: unknown) {
          warnings.push(
            `Facebook (${channelName}): ${
              err instanceof Error ? redactSecretText(err.message, 180) : "Update failed."
            }`
          );
        }
      } else if (platform === "instagram") {
        const hasBackup = Boolean(task.storage_path || task.hosted_video_url);
        if (task.status === "failed" && !hasBackup) {
          warnings.push(
            `Instagram (${channelName}): Failed task has no media backup remaining.`
          );
          continue;
        }
        anyEditable = true;

        const igPayload = formatInstagramPayload({
          title: clean.title,
          description: clean.description,
          tags: sanitizedTags,
        });

        // Reset container_id so the initiate worker builds a fresh IG container with the new caption
        const { data: igRows, error: igErr } = await supabase
          .from("publish_tasks")
          .update({
            caption: igPayload.caption,
            container_id: null,
          })
          .eq("id", task.id)
          .eq("user_id", user.id)
          .in("status", ["scheduled", "failed"])
          .select("id");

        if (igErr || !igRows || igRows.length === 0) {
          warnings.push(
            `Instagram (${channelName}): Task started publishing concurrently; caption was not changed.`
          );
          continue;
        }

        updatedChannels.push(`Instagram (${channelName})`);
      }
    }

    if (!anyEditable) {
      return {
        success: false,
        updatedChannels: [],
        warnings,
        error: "This video is already live or publishing and can no longer be edited.",
      };
    }

    if (updatedChannels.length === 0) {
      return {
        success: false,
        updatedChannels: [],
        warnings,
        error: warnings[0] || "Could not update metadata on any platform.",
      };
    }

    const { error: draftUpdateErr } = await supabase
      .from("video_drafts")
      .update({
        title: clean.title,
        description: clean.description,
        tags: sanitizedTags,
        category_id: clean.categoryId || draft.category_id || "22",
        updated_at: new Date().toISOString(),
      })
      .eq("id", clean.draftId)
      .eq("user_id", user.id);

    if (draftUpdateErr) {
      warnings.push(`Draft record sync note: ${draftUpdateErr.message}`);
    }

    revalidatePath("/history");
    revalidatePath("/history/batches");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");

    return {
      success: true,
      updatedChannels,
      warnings,
    };
  } catch (err: unknown) {
    console.error("[BatchScheduled] Metadata update failed:", err);
    return {
      success: false,
      updatedChannels: [],
      warnings: [],
      error: err instanceof Error ? err.message : "Failed to update scheduled metadata.",
    };
  }
}

/**
 * Reschedules one or more videos inside a bulk scheduled batch by delegating
 * each draft to the existing verified `rescheduleDropAction`.
 */
export async function rescheduleBatchItemsAction(input: {
  items: { draftId: string; scheduledPublishAt: string }[];
}): Promise<{
  success: boolean;
  updatedCount: number;
  skippedCount: number;
  warnings: string[];
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return {
        success: false,
        updatedCount: 0,
        skippedCount: 0,
        warnings: [],
        error: auth.error,
      };
    }

    const parsed = parseBody(batchRescheduleSchema, input);
    if (!parsed.success) {
      return {
        success: false,
        updatedCount: 0,
        skippedCount: 0,
        warnings: [],
        error: parsed.error,
      };
    }

    let updatedCount = 0;
    let skippedCount = 0;
    const warnings: string[] = [];
    const seenDraftIds = new Set<string>();

    for (const item of parsed.data.items) {
      if (seenDraftIds.has(item.draftId)) continue;
      seenDraftIds.add(item.draftId);
      const res = await rescheduleDropAction(item.draftId, item.scheduledPublishAt);
      if (res.success) {
        updatedCount += 1;
        if (res.warning) warnings.push(res.warning);
      } else {
        skippedCount += 1;
        if (res.error) warnings.push(res.error);
      }
    }

    revalidatePath("/history");
    revalidatePath("/history/batches");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");

    if (updatedCount === 0) {
      return {
        success: false,
        updatedCount: 0,
        skippedCount,
        warnings,
        error: warnings[0] || "Could not reschedule selected items.",
      };
    }

    return {
      success: true,
      updatedCount,
      skippedCount,
      warnings,
    };
  } catch (err: unknown) {
    return {
      success: false,
      updatedCount: 0,
      skippedCount: 0,
      warnings: [],
      error: err instanceof Error ? err.message : "Batch reschedule failed.",
    };
  }
}

/**
 * Cancels all unposted scheduled tasks for a single draft in a bulk batch.
 */
export async function cancelBatchItemAction(draftId: string): Promise<{
  success: boolean;
  warning?: string;
  error?: string;
}> {
  const res = await cancelScheduledDropAction(draftId);
  revalidatePath("/history/batches");
  return res;
}

/**
 * Deletes an entire bulk scheduled batch safely:
 * - Cancels all unposted scheduled drops across YouTube, Facebook, and Instagram queue (+ Storage cleanup).
 * - NEVER deletes already-live videos from external platforms.
 * - Preserves video titles and original timestamps on Publish History rows (does not delete `video_drafts`
 *   rows that own live/failed `publish_tasks`, instead clearing `scheduled_publish_at` and `batch_id`
 *   so the batch disappears from Bulk Scheduled & Calendar while keeping audit logs intact).
 * - Skips items currently uploading/processing to avoid racing active uploads.
 */
export async function deleteBatchAction(
  batchKey: string,
  confirmText: string
): Promise<{
  success: boolean;
  cancelledCount: number;
  removedDraftsCount: number;
  preservedLiveCount: number;
  skippedInFlightCount: number;
  warnings: string[];
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: auth.error,
      };
    }
    const { user } = auth;

    if (typeof confirmText !== "string" || confirmText.trim().toLowerCase() !== "delete") {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: 'Please type "delete" to confirm batch deletion.',
      };
    }

    if (!batchKey || !isValidBatchKey(batchKey)) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: "Invalid batch identifier.",
      };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.DRAFT_MUTATION,
      `user:${user.id}:batch_delete`
    );
    if (!rl.allowed) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: `Please wait ${rl.retryAfterSeconds}s before deleting another batch.`,
      };
    }

    const batch = await getScheduledBatchByKeyAction(batchKey);
    if (!batch) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: "Batch not found or already deleted.",
      };
    }

    if (batch.liveTaskCount > 0) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: batch.liveTaskCount,
        skippedInFlightCount: batch.inFlightTaskCount,
        warnings: [],
        error: "Only non-live scheduled batches can be deleted.",
      };
    }

    if (batch.inFlightTaskCount > 0) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: batch.inFlightTaskCount,
        warnings: [],
        error: "Cannot delete batch while videos are actively uploading or publishing.",
      };
    }

    if (batch.scheduledTaskCount === 0) {
      return {
        success: false,
        cancelledCount: 0,
        removedDraftsCount: 0,
        preservedLiveCount: 0,
        skippedInFlightCount: 0,
        warnings: [],
        error: "Only scheduled batches can be deleted.",
      };
    }

    const supabase = await createClient();
    const admin = createAdminClient();
    const warnings: string[] = [];
    let cancelledCount = 0;
    let removedDraftsCount = 0;
    let preservedLiveCount = 0;
    let skippedInFlightCount = 0;

    for (const item of batch.items) {
      if (item.hasInFlightPlatform) {
        skippedInFlightCount += 1;
        warnings.push(
          `"${item.title}": skipped because publishing is currently in progress.`
        );
        continue;
      }

      const liveTasks = item.tasks.filter((t) => t.isLive);
      preservedLiveCount += liveTasks.length;

      // Cancel unposted scheduled/failed-IG tasks directly under the single batch rate-limit check
      // so a 15-video × 3-channel (45-task) batch never hits a mid-loop per-task rate limit.
      const { data: dbTasks } = await supabase
        .from("publish_tasks")
        .select(
          "id, status, platform_video_id, storage_path, social_account_id, scheduled_publish_at, social_accounts ( platform, account_name )"
        )
        .eq("draft_id", item.draftId)
        .eq("user_id", user.id)
        .neq("status", "cancelled");

      let itemHadConcurrentClaim = false;

      for (const dbTask of dbTasks || []) {
        const accRel = Array.isArray(dbTask.social_accounts)
          ? dbTask.social_accounts[0]
          : dbTask.social_accounts;
        const platform = (accRel?.platform as Platform) || "youtube";
        const accountName = accRel?.account_name || "Channel";
        const scheduledMs = dbTask.scheduled_publish_at
          ? new Date(dbTask.scheduled_publish_at).getTime()
          : NaN;
        const isFutureScheduled = !Number.isNaN(scheduledMs) && scheduledMs > Date.now();
        const isAlreadyLive =
          (dbTask.status === "published" && !isFutureScheduled) ||
          (dbTask.status === "scheduled" &&
            (platform === "youtube" || platform === "facebook") &&
            !Number.isNaN(scheduledMs) &&
            scheduledMs <= Date.now());

        if (isAlreadyLive) continue;

        const isUnpostedCancelable =
          dbTask.status === "scheduled" ||
          dbTask.status === "pending" ||
          ((platform === "youtube" || platform === "facebook") &&
            dbTask.status === "published" &&
            isFutureScheduled);

        if (isUnpostedCancelable) {
          if (platform === "youtube" && dbTask.platform_video_id) {
            try {
              const ytToken = await getValidAccessToken(dbTask.social_account_id, user.id);
              const delRes = await fetch(
                `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(
                  dbTask.platform_video_id
                )}`,
                {
                  method: "DELETE",
                  headers: { Authorization: `Bearer ${ytToken}` },
                  signal: AbortSignal.timeout(15_000),
                }
              );
              if (!delRes.ok && delRes.status !== 404) {
                warnings.push(
                  `YouTube (${accountName}): Could not delete scheduled video "${item.title}".`
                );
              }
            } catch (err: unknown) {
              warnings.push(
                `YouTube (${accountName}): ${
                  err instanceof Error ? redactSecretText(err.message, 120) : "Delete failed"
                }`
              );
            }
          } else if (platform === "facebook" && dbTask.platform_video_id) {
            try {
              const { accessToken } = await getValidMetaToken(
                dbTask.social_account_id,
                "facebook",
                user.id
              );
              const delRes = await fetch(
                `https://graph.facebook.com/v21.0/${encodeURIComponent(
                  dbTask.platform_video_id
                )}`,
                {
                  method: "DELETE",
                  headers: { Authorization: `Bearer ${accessToken}` },
                  signal: AbortSignal.timeout(15_000),
                }
              );
              if (!delRes.ok && delRes.status !== 404) {
                warnings.push(
                  `Facebook (${accountName}): Could not delete scheduled video "${item.title}".`
                );
              }
            } catch (err: unknown) {
              warnings.push(
                `Facebook (${accountName}): ${
                  err instanceof Error ? redactSecretText(err.message, 120) : "Delete failed"
                }`
              );
            }
          }

          const { data: cancelledRows, error: cancelTaskErr } = await supabase
            .from("publish_tasks")
            .update({
              status: "cancelled",
              completed_at: new Date().toISOString(),
            })
            .eq("id", dbTask.id)
            .eq("user_id", user.id)
            .in("status", ["scheduled", "pending", "published"])
            .select("id");

          if (cancelTaskErr || !cancelledRows || cancelledRows.length === 0) {
            itemHadConcurrentClaim = true;
            skippedInFlightCount += 1;
            warnings.push(
              `${accountName}: "${item.title}" started publishing concurrently and was not cancelled.`
            );
            continue;
          }

          cancelledCount += 1;
        }

        // Remove temporary scheduled video from Supabase Storage when unreferenced (including failed IG)
        if (dbTask.storage_path) {
          await cleanupStorageIfUnused(admin, dbTask.storage_path, dbTask.id);
        }
      }

      if (itemHadConcurrentClaim) {
        continue;
      }

      // Preserve scheduled_publish_at on any live/failed task row that doesn't already store it
      if (item.scheduledPublishAt) {
        await supabase
          .from("publish_tasks")
          .update({ scheduled_publish_at: item.scheduledPublishAt })
          .eq("draft_id", item.draftId)
          .eq("user_id", user.id)
          .is("scheduled_publish_at", null);
      }

      // Detach draft from Bulk Scheduled & Calendar while preserving Publish History titles
      const { error: detachErr } = await supabase
        .from("video_drafts")
        .update({
          scheduled_publish_at: null,
          batch_id: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.draftId)
        .eq("user_id", user.id);

      if (detachErr) {
        warnings.push(`"${item.title}": could not clear batch entry (${detachErr.message}).`);
      } else {
        removedDraftsCount += 1;
      }
    }

    revalidatePath("/history");
    revalidatePath("/history/batches");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/upload");

    if (removedDraftsCount === 0 && skippedInFlightCount > 0) {
      return {
        success: false,
        cancelledCount,
        removedDraftsCount,
        preservedLiveCount,
        skippedInFlightCount,
        warnings,
        error: "Cannot delete batch while videos are actively uploading or publishing.",
      };
    }

    return {
      success: true,
      cancelledCount,
      removedDraftsCount,
      preservedLiveCount,
      skippedInFlightCount,
      warnings,
    };
  } catch (err: unknown) {
    console.error("[BatchScheduled] deleteBatchAction failed:", err);
    return {
      success: false,
      cancelledCount: 0,
      removedDraftsCount: 0,
      preservedLiveCount: 0,
      skippedInFlightCount: 0,
      warnings: [],
      error: err instanceof Error ? err.message : "Failed to delete batch.",
    };
  }
}
