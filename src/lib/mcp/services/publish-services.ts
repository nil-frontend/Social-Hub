import { createAdminClient } from "@/lib/supabase/admin";
import { probeHostedVideoUrl } from "@/lib/storage/probe-hosted-url";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import {
  assertHostnameResolvesPublicly,
  validateSafeStoragePath,
} from "@/lib/security/url-safety";
import {
  formatFacebookPayload,
  formatInstagramPayload,
} from "@/lib/ai/metadata-transformer";
import { sanitizeYouTubeTags } from "@/lib/utils/tags";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { redactSecretText } from "@/lib/utils/error-sanitizer";
import { validateScheduleTimestamp } from "@/lib/utils/schedule-bounds";
import {
  uuidSchema,
  validateFacebookScheduleWindow,
} from "@/lib/validation/schemas";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import {
  deactivateMetaAccountIfRevoked,
  getValidMetaToken,
} from "@/lib/meta/token-manager";
import { cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { getScheduledBatchByKeyForUser } from "@/lib/mcp/services/read-services";
import type { Platform } from "@/types/database";

const META_GRAPH_VERSION = "v21.0";

const INTERVAL_MS_MAP: Record<string, number> = {
  "4h": 4 * 60 * 60 * 1000,
  "8h": 8 * 60 * 60 * 1000,
  "12h": 12 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "48h": 48 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

function isValidBatchKey(key: string): boolean {
  if (uuidSchema.safeParse(key).success) return true;
  if (key.startsWith("legacy-")) {
    return uuidSchema.safeParse(key.slice("legacy-".length)).success;
  }
  return false;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? val[0] ?? null : val;
}

/**
 * 1. Schedule an Instagram Reel directly from a publicly streamable Hosted Video URL.
 */
export async function scheduleInstagramFromUrlForUser(
  userId: string,
  input: {
    socialAccountId: string;
    hostedVideoUrl: string;
    title: string;
    description?: string;
    tags?: string[];
    captionOverride?: string;
    scheduledPublishAt: string;
  }
) {
  const admin = createAdminClient();

  const schedCheck = validateScheduleTimestamp(input.scheduledPublishAt, [
    "instagram",
  ]);
  if (!schedCheck.valid) {
    throw new Error(
      schedCheck.error || "Instagram schedule time must be at least 5 minutes in the future."
    );
  }
  const scheduledIso = new Date(input.scheduledPublishAt).toISOString();

  // Verify active Instagram account ownership
  const { data: account, error: accErr } = await admin
    .from("social_accounts")
    .select("id, platform, account_name, is_active")
    .eq("id", input.socialAccountId)
    .eq("user_id", userId)
    .maybeSingle();

  if (accErr || !account || account.platform !== "instagram") {
    throw new Error("Instagram account not found or access denied.");
  }
  if (!account.is_active) {
    throw new Error(
      "Instagram account is inactive. Please reconnect it in Social-Hub Channels."
    );
  }

  // Re-validate Hosted URL via DNS-pinned SSRF probe
  const probe = await probeHostedVideoUrl(input.hostedVideoUrl);
  if (!probe.valid) {
    throw new Error(`Hosted video URL validation failed: ${probe.error}`);
  }

  const sanitizedTags = sanitizeYouTubeTags(input.tags || [], 490, 50);
  const finalCaption = input.captionOverride?.trim()
    ? input.captionOverride.trim().slice(0, 2200)
    : formatInstagramPayload({
        title: input.title,
        description: input.description || "",
        tags: sanitizedTags,
      }).caption;

  const { data: draft, error: draftErr } = await admin
    .from("video_drafts")
    .insert({
      user_id: userId,
      draft_type: "single",
      batch_payload: null,
      title: input.title.trim().slice(0, 150),
      description: (input.description || "").slice(0, 5000),
      tags: sanitizedTags,
      category_id: "22",
      privacy_status: "public",
      made_for_kids: false,
      scheduled_publish_at: scheduledIso,
      thumbnail_url: null,
      original_filename: "hosted-url-video.mp4",
      file_size_bytes: probe.sizeBytes,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (draftErr || !draft) {
    throw new Error(draftErr?.message || "Failed to create schedule draft.");
  }

  const { data: task, error: taskErr } = await admin
    .from("publish_tasks")
    .insert({
      user_id: userId,
      draft_id: draft.id,
      social_account_id: account.id,
      status: "scheduled",
      progress_percent: 100,
      hosted_video_url: probe.normalizedUrl,
      storage_path: null,
      caption: finalCaption,
      scheduled_publish_at: scheduledIso,
      retry_count: 0,
    })
    .select("id")
    .single();

  if (taskErr || !task) {
    // Clean up orphan draft row best-effort
    await admin
      .from("video_drafts")
      .delete()
      .eq("id", draft.id)
      .eq("user_id", userId);
    throw new Error(taskErr?.message || "Failed to queue Instagram publish task.");
  }

  return {
    taskId: task.id,
    draftId: draft.id,
    platform: "instagram" as const,
    channelName: account.account_name,
    status: "scheduled" as const,
    scheduledPublishAt: scheduledIso,
    normalizedUrl: probe.normalizedUrl,
    provider: probe.provider,
    sizeBytes: probe.sizeBytes,
    captionLength: finalCaption.length,
  };
}

/**
 * 2. Schedule a Facebook Page video natively via Meta Graph API `file_url`.
 */
export async function scheduleFacebookFromUrlForUser(
  userId: string,
  input: {
    socialAccountId: string;
    hostedVideoUrl: string;
    title: string;
    description?: string;
    tags?: string[];
    scheduledPublishAt: string;
  }
) {
  const fbWin = validateFacebookScheduleWindow(input.scheduledPublishAt);
  if (!fbWin.valid) {
    throw new Error(fbWin.error || "Invalid Facebook scheduling window (10 min – 30 days).");
  }
  const scheduledDate = new Date(input.scheduledPublishAt);
  const scheduledIso = scheduledDate.toISOString();
  const scheduledUnixTime = Math.floor(scheduledDate.getTime() / 1000);

  // Re-validate Hosted URL via DNS-pinned SSRF probe
  const probe = await probeHostedVideoUrl(input.hostedVideoUrl);
  if (!probe.valid) {
    throw new Error(`Hosted video URL validation failed: ${probe.error}`);
  }

  // Retrieve decrypted Page Access Token (verifies active FB account & ownership)
  const { accessToken, account } = await getValidMetaToken(
    input.socialAccountId,
    "facebook",
    userId
  );
  const pageId = account.platform_account_id;
  const sanitizedTags = sanitizeYouTubeTags(input.tags || [], 490, 50);
  const fbPayload = formatFacebookPayload({
    title: input.title,
    description: input.description || "",
    tags: sanitizedTags,
  });

  const finishUrl = `https://graph-video.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
    pageId
  )}/videos`;

  const res = await fetch(finishUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      file_url: probe.normalizedUrl,
      title: fbPayload.title,
      description: fbPayload.description,
      published: false,
      scheduled_publish_time: scheduledUnixTime,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const metaJson = await res.json().catch(() => ({}));
  if (!res.ok) {
    await deactivateMetaAccountIfRevoked(input.socialAccountId, metaJson);
    const reason =
      redactSecretText(metaJson?.error?.message, 300) ||
      `Facebook API returned HTTP ${res.status}`;
    throw new Error(`Facebook scheduling failed: ${reason}`);
  }

  const videoId =
    typeof metaJson?.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(metaJson.id)
      ? metaJson.id
      : null;
  if (!videoId) {
    throw new Error("Facebook API did not return a valid video ID.");
  }

  const videoUrl = `https://www.facebook.com/${encodeURIComponent(
    pageId
  )}/videos/${encodeURIComponent(videoId)}`;

  const admin = createAdminClient();
  const { data: draft, error: draftErr } = await admin
    .from("video_drafts")
    .insert({
      user_id: userId,
      draft_type: "single",
      batch_payload: null,
      title: input.title.trim().slice(0, 150),
      description: (input.description || "").slice(0, 5000),
      tags: sanitizedTags,
      category_id: "22",
      privacy_status: "public",
      made_for_kids: false,
      scheduled_publish_at: scheduledIso,
      thumbnail_url: null,
      original_filename: "hosted-url-video.mp4",
      file_size_bytes: probe.sizeBytes,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (draftErr || !draft) {
    return {
      warning:
        "Video was scheduled on Facebook, but failed to persist the draft record in Social-Hub.",
      platform: "facebook" as const,
      channelName: account.account_name,
      videoId,
      videoUrl,
      scheduledPublishAt: scheduledIso,
    };
  }

  const { data: task, error: taskErr } = await admin
    .from("publish_tasks")
    .insert({
      user_id: userId,
      draft_id: draft.id,
      social_account_id: account.id,
      status: "scheduled",
      progress_percent: 100,
      platform_video_id: videoId,
      platform_video_url: videoUrl,
      hosted_video_url: probe.normalizedUrl,
      storage_path: null,
      scheduled_publish_at: scheduledIso,
      retry_count: 0,
    })
    .select("id")
    .single();

  if (taskErr) {
    await admin.from("video_drafts").delete().eq("id", draft.id).eq("user_id", userId);
  }

  return {
    taskId: task?.id ?? null,
    draftId: draft.id,
    platform: "facebook" as const,
    channelName: account.account_name,
    status: "scheduled" as const,
    videoId,
    videoUrl,
    scheduledPublishAt: scheduledIso,
    normalizedUrl: probe.normalizedUrl,
    provider: probe.provider,
    warning: taskErr
      ? "Video was scheduled on Facebook, but failed to link the publish_tasks row."
      : undefined,
  };
}

/**
 * 3. Updates metadata on a scheduled, not-yet-live video across YT, FB, and queued IG tasks.
 */
export async function updateScheduledMetadataForUser(
  userId: string,
  input: {
    draftId: string;
    title: string;
    description?: string;
    tags?: string[];
    categoryId?: string;
  }
) {
  const admin = createAdminClient();

  const { data: draft, error: draftErr } = await admin
    .from("video_drafts")
    .select("id, description, tags, category_id, scheduled_publish_at")
    .eq("id", input.draftId)
    .eq("user_id", userId)
    .maybeSingle();

  if (draftErr || !draft) {
    throw new Error("Scheduled video not found or access denied.");
  }

  const cleanDesc = (
    input.description !== undefined ? input.description : draft.description || ""
  ).slice(0, 5000);
  const existingTags = Array.isArray(draft.tags) ? (draft.tags as string[]) : [];
  const sanitizedTags = sanitizeYouTubeTags(
    input.tags !== undefined ? input.tags : existingTags,
    490,
    50
  );

  const { data: tasks, error: tasksErr } = await admin
    .from("publish_tasks")
    .select(
      `
      id,
      status,
      social_account_id,
      platform_video_id,
      storage_path,
      hosted_video_url,
      scheduled_publish_at,
      social_accounts ( platform, account_name )
    `
    )
    .eq("draft_id", input.draftId)
    .eq("user_id", userId)
    .neq("status", "cancelled");

  if (tasksErr) throw new Error(tasksErr.message);

  const nowMs = Date.now();
  const updatedChannels: string[] = [];
  const warnings: string[] = [];
  let anyEditable = false;

  for (const task of tasks || []) {
    const acc = unwrapSingle<{ platform: string; account_name: string }>(
      task.social_accounts
    );
    const platform = (acc?.platform as Platform) || "youtube";
    const channelName = acc?.account_name || "Connected Channel";
    const effectiveScheduledAt =
      task.scheduled_publish_at || draft.scheduled_publish_at;
    const effectiveStatus = resolveEffectiveTaskStatus({
      status: task.status,
      platform,
      scheduledPublishAt: effectiveScheduledAt,
      nowMs,
    });

    if (effectiveStatus === "published") {
      warnings.push(`${channelName}: Already live — skipped metadata edit.`);
      continue;
    }
    if (
      task.status === "uploading" ||
      effectiveStatus === "processing" ||
      effectiveStatus === "pending"
    ) {
      warnings.push(
        `${channelName}: Publishing in progress — skipped metadata edit.`
      );
      continue;
    }

    if (platform === "youtube") {
      if (!task.platform_video_id) {
        warnings.push(`${channelName}: No YouTube video ID available.`);
        continue;
      }
      anyEditable = true;
      try {
        const ytToken = await getValidAccessToken(task.social_account_id, userId);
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
              redactSecretText(getJson?.error?.message, 180) ||
              "Could not read video snippet."
            }`
          );
          continue;
        }

        const existingSnippet = getJson.items[0].snippet as Record<string, unknown>;
        const ytTitle = input.title.replace(/[<>]/g, "").trim().slice(0, 100);
        const ytDesc = cleanDesc.replace(/[<>]/g, "").slice(0, 5000);
        const writableSnippet: Record<string, unknown> = {
          title: ytTitle || String(existingSnippet.title || "").slice(0, 100),
          description: ytDesc,
          tags: sanitizedTags,
          categoryId:
            input.categoryId ||
            String(existingSnippet.categoryId || draft.category_id || "22"),
        };
        if (typeof existingSnippet.defaultLanguage === "string") {
          writableSnippet.defaultLanguage = existingSnippet.defaultLanguage;
        }
        if (typeof existingSnippet.defaultAudioLanguage === "string") {
          writableSnippet.defaultAudioLanguage =
            existingSnippet.defaultAudioLanguage;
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
            putRes.status === 403 && /insufficient|scope|permission/i.test(rawDetail);
          warnings.push(
            isScopeErr
              ? `YouTube (${channelName}): Insufficient edit permission. Reconnect in Channels.`
              : `YouTube (${channelName}): ${
                  redactSecretText(rawDetail, 180) || "Metadata update failed."
                }`
          );
          continue;
        }

        updatedChannels.push(`YouTube (${channelName})`);
      } catch (err) {
        warnings.push(
          `YouTube (${channelName}): ${
            err instanceof Error ? redactSecretText(err.message, 180) : "Update failed."
          }`
        );
      }
    } else if (platform === "facebook") {
      if (!task.platform_video_id) {
        warnings.push(`${channelName}: No Facebook video ID available.`);
        continue;
      }
      anyEditable = true;
      try {
        const { accessToken } = await getValidMetaToken(
          task.social_account_id,
          "facebook",
          userId
        );
        const fbPayload = formatFacebookPayload({
          title: input.title,
          description: cleanDesc,
          tags: sanitizedTags,
        });
        const fbRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            task.platform_video_id
          )}`,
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
      } catch (err) {
        warnings.push(
          `Facebook (${channelName}): ${
            err instanceof Error ? redactSecretText(err.message, 180) : "Update failed."
          }`
        );
      }
    } else if (platform === "instagram") {
      if (task.status === "failed" && !task.storage_path && !task.hosted_video_url) {
        warnings.push(
          `Instagram (${channelName}): Failed task has no media backup remaining.`
        );
        continue;
      }
      anyEditable = true;
      const igPayload = formatInstagramPayload({
        title: input.title,
        description: cleanDesc,
        tags: sanitizedTags,
      });

      const { data: igRows, error: igErr } = await admin
        .from("publish_tasks")
        .update({
          caption: igPayload.caption,
          container_id: null,
        })
        .eq("id", task.id)
        .eq("user_id", userId)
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
    throw new Error(
      "This video is already live or publishing and can no longer be edited."
    );
  }
  if (updatedChannels.length === 0) {
    throw new Error(warnings[0] || "Could not update metadata on any platform.");
  }

  await admin
    .from("video_drafts")
    .update({
      title: input.title.trim().slice(0, 150),
      description: cleanDesc,
      tags: sanitizedTags,
      category_id: input.categoryId || draft.category_id || "22",
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.draftId)
    .eq("user_id", userId);

  return {
    draftId: input.draftId,
    updatedChannels,
    warnings,
  };
}

/**
 * 4. Reschedules a single drop (draft or specific channel task) across YT, FB, and IG queue.
 */
export async function rescheduleDropForUser(
  userId: string,
  input: {
    draftId: string;
    newScheduledPublishAt: string;
    taskId?: string;
  }
) {
  const scheduledDate = new Date(input.newScheduledPublishAt);
  if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
    throw new Error("Scheduled release time must be in the future.");
  }
  const isoString = scheduledDate.toISOString();
  const admin = createAdminClient();

  const { data: ownedDraft, error: draftErr } = await admin
    .from("video_drafts")
    .select("id, scheduled_publish_at")
    .eq("id", input.draftId)
    .eq("user_id", userId)
    .maybeSingle();

  if (draftErr || !ownedDraft) {
    throw new Error("Scheduled draft not found or access denied.");
  }

  const isSingleTask = Boolean(input.taskId);
  const { data: allTasks, error: tasksErr } = await admin
    .from("publish_tasks")
    .select(
      `
      id,
      status,
      retry_count,
      storage_path,
      hosted_video_url,
      platform_video_id,
      social_account_id,
      scheduled_publish_at,
      social_accounts ( platform, account_name, is_active )
    `
    )
    .eq("draft_id", input.draftId)
    .eq("user_id", userId)
    .neq("status", "cancelled");

  if (tasksErr) throw new Error(tasksErr.message);

  const activeTasks = allTasks || [];
  const targetTasks = isSingleTask
    ? activeTasks.filter((t) => t.id === input.taskId)
    : activeTasks;

  if (isSingleTask && targetTasks.length === 0) {
    throw new Error("Scheduled channel task not found or access denied.");
  }

  const updatedTaskIds: string[] = [];
  const warnings: string[] = [];

  for (const task of targetTasks) {
    const acc = unwrapSingle<{ platform: string; account_name: string; is_active?: boolean }>(
      task.social_accounts
    );
    const platform = (acc?.platform as Platform) || "youtube";
    const accountName = acc?.account_name || "Channel";

    if (task.status === "processing" || task.status === "uploading") {
      const msg = `${accountName}: Cannot reschedule while upload/publishing is in progress.`;
      if (isSingleTask) throw new Error(msg);
      warnings.push(msg);
      continue;
    }

    const effectiveScheduledAt =
      task.scheduled_publish_at || ownedDraft.scheduled_publish_at || null;
    const effectiveStatus = resolveEffectiveTaskStatus({
      status: task.status,
      platform,
      scheduledPublishAt: effectiveScheduledAt,
    });
    if (effectiveStatus === "published") {
      const msg = `${accountName}: Video is already published and live.`;
      if (isSingleTask) throw new Error(msg);
      warnings.push(msg);
      continue;
    }

    if (platform === "facebook" && task.platform_video_id) {
      const fbWin = validateFacebookScheduleWindow(isoString);
      if (!fbWin.valid) {
        if (isSingleTask) throw new Error(fbWin.error);
        warnings.push(`${accountName}: ${fbWin.error}`);
        continue;
      }
      try {
        const { accessToken } = await getValidMetaToken(
          task.social_account_id,
          "facebook",
          userId
        );
        const fbRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            task.platform_video_id
          )}`,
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
            redactSecretText(errBody?.error?.message, 180) ||
            "Could not update schedule on Meta."
          }`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }
        await admin
          .from("publish_tasks")
          .update({ scheduled_publish_at: isoString })
          .eq("id", task.id)
          .eq("user_id", userId);
        updatedTaskIds.push(task.id);
      } catch (err) {
        const msg = `Facebook (${accountName}): ${
          err instanceof Error ? redactSecretText(err.message, 180) : "Sync failed"
        }`;
        if (isSingleTask) throw new Error(msg);
        warnings.push(msg);
      }
    } else if (platform === "youtube" && task.platform_video_id) {
      try {
        const ytToken = await getValidAccessToken(task.social_account_id, userId);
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
        const existingStatus = getJson?.items?.[0]?.status;
        if (!getRes.ok || !existingStatus) {
          const msg = `YouTube (${accountName}): ${
            redactSecretText(getJson?.error?.message, 180) ||
            "Video not found or status unreadable."
          }`;
          if (isSingleTask) throw new Error(msg);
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
          const isScopeErr =
            ytRes.status === 403 && /insufficient|scope|permission/i.test(rawDetail);
          const msg = isScopeErr
            ? `YouTube (${accountName}): Insufficient permission to edit schedule. Reconnect in Channels.`
            : `YouTube (${accountName}): ${
                redactSecretText(rawDetail, 180) || "Could not update publishAt."
              }`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }

        await admin
          .from("publish_tasks")
          .update({ scheduled_publish_at: isoString })
          .eq("id", task.id)
          .eq("user_id", userId);
        updatedTaskIds.push(task.id);
      } catch (err) {
        const msg = `YouTube (${accountName}): ${
          err instanceof Error ? redactSecretText(err.message, 180) : "Sync failed"
        }`;
        if (isSingleTask) throw new Error(msg);
        warnings.push(msg);
      }
    } else if (
      platform === "instagram" &&
      (task.status === "scheduled" || task.status === "failed")
    ) {
      if (task.status === "failed") {
        if (acc?.is_active === false) {
          const msg = `Instagram (${accountName}): Channel is inactive. Reconnect it in Channels before retrying.`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }
        const currentRetries = Number(task.retry_count ?? 0);
        if (currentRetries >= 10) {
          const msg = `Instagram (${accountName}): Maximum retry limit reached.`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }

        const hasValidStorage = Boolean(
          task.storage_path && validateSafeStoragePath(task.storage_path, userId)
        );
        let hasValidHostedUrl = false;
        if (task.hosted_video_url) {
          try {
            const { normalizedUrl } = normalizeHostedVideoUrl(task.hosted_video_url);
            await assertHostnameResolvesPublicly(new URL(normalizedUrl).hostname);
            hasValidHostedUrl = true;
          } catch {
            hasValidHostedUrl = false;
          }
        }
        if (!hasValidStorage && !hasValidHostedUrl) {
          const msg = `Instagram (${accountName}): No valid stored video backup or public Hosted URL remains.`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }

        if (hasValidStorage && !hasValidHostedUrl && task.storage_path) {
          const lastSlash = task.storage_path.lastIndexOf("/");
          const folder = task.storage_path.slice(0, lastSlash);
          const fileName = task.storage_path.slice(lastSlash + 1);
          const { data: listed, error: listErr } = await admin.storage
            .from("scheduled-videos")
            .list(folder, { limit: 100, search: fileName });
          if (
            !listErr &&
            (!listed || !listed.some((f) => f.name === fileName && f.id !== null))
          ) {
            await admin
              .from("publish_tasks")
              .update({ storage_path: null })
              .eq("id", task.id)
              .eq("user_id", userId);
            const msg = `Instagram (${accountName}): Temporary scheduled video file is no longer in storage.`;
            if (isSingleTask) throw new Error(msg);
            warnings.push(msg);
            continue;
          }
        }

        const { data: igRows, error: igErr } = await admin
          .from("publish_tasks")
          .update({
            status: "scheduled",
            container_id: null,
            retry_count: currentRetries + 1,
            scheduled_publish_at: isoString,
            next_retry_at: null,
            error_message: null,
            error_code: null,
            error_stage: null,
            error_details: null,
          })
          .eq("id", task.id)
          .eq("user_id", userId)
          .eq("status", "failed")
          .select("id");

        if (igErr || !igRows || igRows.length === 0) {
          const msg = `Instagram (${accountName}): Task state changed concurrently.`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }
        updatedTaskIds.push(task.id);
      } else {
        const { data: igRows, error: igErr } = await admin
          .from("publish_tasks")
          .update({
            status: "scheduled",
            scheduled_publish_at: isoString,
            next_retry_at: null,
            error_message: null,
            error_code: null,
            error_stage: null,
            error_details: null,
          })
          .eq("id", task.id)
          .eq("user_id", userId)
          .eq("status", "scheduled")
          .select("id");

        if (igErr || !igRows || igRows.length === 0) {
          const msg = `Instagram (${accountName}): Task state changed concurrently.`;
          if (isSingleTask) throw new Error(msg);
          warnings.push(msg);
          continue;
        }
        updatedTaskIds.push(task.id);
      }
    } else {
      const msg = `${accountName}: Task with status '${task.status}' on ${platform} cannot be rescheduled (no remote video ID).`;
      if (isSingleTask) throw new Error(msg);
      warnings.push(msg);
      continue;
    }
  }

  if (updatedTaskIds.length === 0 && targetTasks.length > 0) {
    throw new Error(warnings[0] || "Could not reschedule any target task.");
  }

  if (!isSingleTask || activeTasks.length <= 1) {
    await admin
      .from("video_drafts")
      .update({
        scheduled_publish_at: isoString,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.draftId)
      .eq("user_id", userId);
  }

  return {
    draftId: input.draftId,
    scheduledPublishAt: isoString,
    updatedTaskIds,
    warnings,
  };
}

/**
 * 5. Reschedules a bulk scheduled batch timeline.
 * ALWAYS defaults `dryRun` to `true` so callers preview exact proposed slots before mutating.
 */
export async function rescheduleBatchTimelineForUser(
  userId: string,
  input: {
    batchKey: string;
    startDateTime?: string;
    intervalPreset?: "4h" | "8h" | "12h" | "24h" | "48h" | "weekly";
    explicitItems?: Array<{ draftId: string; scheduledPublishAt: string }>;
    dryRun?: boolean;
  }
) {
  if (!isValidBatchKey(input.batchKey)) {
    throw new Error("Invalid batchKey format.");
  }
  const dryRun = input.dryRun !== false; // default true!

  const batch = await getScheduledBatchByKeyForUser(userId, input.batchKey);
  if (!batch) {
    throw new Error("Scheduled batch not found or access denied.");
  }

  const seenDraftIds = new Set<string>();
  const proposedSlots: Array<{
    draftId: string;
    title: string;
    oldScheduledAt: string | null;
    newScheduledAt: string | null;
    action: "update" | "skip_live" | "skip_in_flight" | "invalid";
    reason?: string;
  }> = [];

  if (input.explicitItems && input.explicitItems.length > 0) {
    const itemById = new Map(batch.items.map((i) => [i.draftId, i]));
    for (const req of input.explicitItems) {
      if (seenDraftIds.has(req.draftId)) continue;
      seenDraftIds.add(req.draftId);
      const batchItem = itemById.get(req.draftId);
      if (!batchItem) {
        proposedSlots.push({
          draftId: req.draftId,
          title: "Unknown",
          oldScheduledAt: null,
          newScheduledAt: req.scheduledPublishAt,
          action: "invalid",
          reason: "Draft does not belong to this batch.",
        });
        continue;
      }
      if (batchItem.tasks.every((t) => t.isLive)) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: req.scheduledPublishAt,
          action: "skip_live",
          reason: "All channels are already live.",
        });
        continue;
      }
      if (batchItem.tasks.some((t) => t.isInFlight)) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: req.scheduledPublishAt,
          action: "skip_in_flight",
          reason: "Publishing is currently in progress.",
        });
        continue;
      }
      const platforms = Array.from(
        new Set(batchItem.tasks.filter((t) => !t.isLive).map((t) => t.platform))
      );
      const winCheck = validateScheduleTimestamp(req.scheduledPublishAt, platforms);
      if (!winCheck.valid) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: req.scheduledPublishAt,
          action: "invalid",
          reason: winCheck.error || "Invalid schedule time.",
        });
        continue;
      }
      proposedSlots.push({
        draftId: batchItem.draftId,
        title: batchItem.title,
        oldScheduledAt: batchItem.scheduledPublishAt,
        newScheduledAt: new Date(req.scheduledPublishAt).toISOString(),
        action: "update",
      });
    }
  } else {
    if (!input.startDateTime || !input.intervalPreset) {
      throw new Error(
        "Provide either explicitItems OR both startDateTime and intervalPreset."
      );
    }
    const startMs = new Date(input.startDateTime).getTime();
    const stepMs = INTERVAL_MS_MAP[input.intervalPreset];
    if (Number.isNaN(startMs) || !stepMs) {
      throw new Error("Invalid startDateTime or intervalPreset.");
    }

    let slotIdx = 0;
    for (const batchItem of batch.items) {
      if (seenDraftIds.has(batchItem.draftId)) continue;
      seenDraftIds.add(batchItem.draftId);

      if (batchItem.tasks.every((t) => t.isLive)) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: null,
          action: "skip_live",
          reason: "All channels are already live.",
        });
        continue;
      }
      if (batchItem.tasks.some((t) => t.isInFlight)) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: null,
          action: "skip_in_flight",
          reason: "Publishing is currently in progress.",
        });
        continue;
      }

      const candidateIso = new Date(startMs + slotIdx * stepMs).toISOString();
      slotIdx += 1;

      const platforms = Array.from(
        new Set(batchItem.tasks.filter((t) => !t.isLive).map((t) => t.platform))
      );
      const winCheck = validateScheduleTimestamp(candidateIso, platforms);
      if (!winCheck.valid) {
        proposedSlots.push({
          draftId: batchItem.draftId,
          title: batchItem.title,
          oldScheduledAt: batchItem.scheduledPublishAt,
          newScheduledAt: candidateIso,
          action: "invalid",
          reason: winCheck.error || "Invalid schedule time.",
        });
        continue;
      }

      proposedSlots.push({
        draftId: batchItem.draftId,
        title: batchItem.title,
        oldScheduledAt: batchItem.scheduledPublishAt,
        newScheduledAt: candidateIso,
        action: "update",
      });
    }
  }

  const updateCount = proposedSlots.filter((s) => s.action === "update").length;
  const invalidCount = proposedSlots.filter((s) => s.action === "invalid").length;

  if (dryRun) {
    return {
      dryRun: true,
      batchKey: batch.batchKey,
      batchTitle: batch.title,
      proposedUpdateCount: updateCount,
      invalidCount,
      slots: proposedSlots,
      note: "Preview only. Re-run with dryRun: false to apply these schedule updates.",
    };
  }

  let updatedCount = 0;
  let skippedCount = 0;
  const warnings: string[] = [];

  for (const slot of proposedSlots) {
    if (slot.action !== "update" || !slot.newScheduledAt) {
      skippedCount += 1;
      if (slot.reason) warnings.push(`"${slot.title}": ${slot.reason}`);
      continue;
    }
    try {
      const res = await rescheduleDropForUser(userId, {
        draftId: slot.draftId,
        newScheduledPublishAt: slot.newScheduledAt,
      });
      updatedCount += 1;
      if (res.warnings.length > 0) warnings.push(...res.warnings);
    } catch (err) {
      skippedCount += 1;
      warnings.push(
        `"${slot.title}": ${
          err instanceof Error ? err.message : "Reschedule failed."
        }`
      );
    }
  }

  return {
    dryRun: false,
    batchKey: batch.batchKey,
    batchTitle: batch.title,
    updatedCount,
    skippedCount,
    warnings,
  };
}

/**
 * 6. Re-queues a failed Instagram task owned by `userId` with full media & retry checks.
 */
export async function retryFailedInstagramTaskForUser(
  userId: string,
  taskId: string
) {
  const admin = createAdminClient();
  const { data: task, error: fetchErr } = await admin
    .from("publish_tasks")
    .select(
      "id, status, storage_path, hosted_video_url, retry_count, social_accounts(platform, is_active, account_name)"
    )
    .eq("id", taskId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr || !task) {
    throw new Error("Task not found or access denied.");
  }
  if (task.status !== "failed") {
    throw new Error("Only failed Instagram tasks can be retried.");
  }
  if ((task.retry_count ?? 0) >= 10) {
    throw new Error("Maximum retry limit (10) reached for this task.");
  }

  const acc = unwrapSingle<{
    platform?: string;
    is_active?: boolean;
    account_name?: string;
  }>(task.social_accounts);

  if (!acc || acc.platform !== "instagram" || !acc.is_active) {
    throw new Error(
      "Connected Instagram account is inactive or missing. Reconnect it in Channels."
    );
  }

  const hasValidStorage = Boolean(
    task.storage_path && validateSafeStoragePath(task.storage_path, userId)
  );
  let hasValidHostedUrl = false;
  if (task.hosted_video_url) {
    try {
      const { normalizedUrl } = normalizeHostedVideoUrl(task.hosted_video_url);
      await assertHostnameResolvesPublicly(new URL(normalizedUrl).hostname);
      hasValidHostedUrl = true;
    } catch {
      hasValidHostedUrl = false;
    }
  }

  if (!hasValidStorage && !hasValidHostedUrl) {
    throw new Error(
      "No valid stored video backup or public Hosted URL remains for this task. Re-upload required."
    );
  }

  if (hasValidStorage && !hasValidHostedUrl && task.storage_path) {
    const lastSlash = task.storage_path.lastIndexOf("/");
    const folder = task.storage_path.slice(0, lastSlash);
    const fileName = task.storage_path.slice(lastSlash + 1);
    const { data: listed, error: listErr } = await admin.storage
      .from("scheduled-videos")
      .list(folder, { limit: 100, search: fileName });

    if (
      !listErr &&
      (!listed || !listed.some((f) => f.name === fileName && f.id !== null))
    ) {
      await admin
        .from("publish_tasks")
        .update({ storage_path: null })
        .eq("id", taskId)
        .eq("user_id", userId);
      throw new Error(
        "The temporary scheduled video file is no longer in storage. Re-upload required."
      );
    }
  }

  const retryAt = new Date(Date.now() + 15_000).toISOString();
  const { data: updatedRows, error: updateErr } = await admin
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
    .eq("id", taskId)
    .eq("user_id", userId)
    .eq("status", "failed")
    .select("id");

  if (updateErr) throw new Error(updateErr.message);
  if (!updatedRows || updatedRows.length === 0) {
    throw new Error("Task state changed concurrently.");
  }

  return {
    taskId,
    channelName: acc.account_name || "Instagram",
    status: "scheduled" as const,
    retryCount: (task.retry_count ?? 0) + 1,
    scheduledPublishAt: retryAt,
  };
}

/**
 * 7. Cancels an unposted scheduled drop (`mcp:delete`).
 * Defaults `dryRun: true`. Never deletes already-live videos on external platforms.
 */
export async function cancelScheduledDropForUser(
  userId: string,
  input: {
    draftId: string;
    taskId?: string;
    dryRun?: boolean;
  }
) {
  const dryRun = input.dryRun !== false; // default true!
  const admin = createAdminClient();
  const isSingleTask = Boolean(input.taskId);

  const { data: allTasks, error: tasksErr } = await admin
    .from("publish_tasks")
    .select(
      `
      id,
      status,
      platform_video_id,
      storage_path,
      social_account_id,
      scheduled_publish_at,
      social_accounts ( platform, account_name ),
      video_drafts ( scheduled_publish_at )
    `
    )
    .eq("draft_id", input.draftId)
    .eq("user_id", userId)
    .neq("status", "cancelled");

  if (tasksErr) throw new Error(tasksErr.message);

  const activeTasks = allTasks || [];
  const targetTasks = isSingleTask
    ? activeTasks.filter((t) => t.id === input.taskId)
    : activeTasks;

  if (isSingleTask && targetTasks.length === 0) {
    throw new Error("Scheduled channel task not found or access denied.");
  }
  if (activeTasks.length === 0) {
    throw new Error("No active tasks found for this draft.");
  }

  const nowMs = Date.now();
  const REMOTE_DELETE_BUFFER_MS = 60_000;
  const preview = targetTasks.map((t) => {
    const acc = unwrapSingle<{ platform: string; account_name: string }>(
      t.social_accounts
    );
    const draftMeta = unwrapSingle<{ scheduled_publish_at: string | null }>(
      t.video_drafts
    );
    const platform = (acc?.platform as Platform) || "youtube";
    const effectiveScheduledAt =
      t.scheduled_publish_at || draftMeta?.scheduled_publish_at || null;
    const schedMs = effectiveScheduledAt
      ? new Date(effectiveScheduledAt).getTime()
      : NaN;
    const isSafelyFuture =
      !Number.isNaN(schedMs) && schedMs > nowMs + REMOTE_DELETE_BUFFER_MS;
    const effectiveStatus = resolveEffectiveTaskStatus({
      status: t.status,
      platform,
      scheduledPublishAt: effectiveScheduledAt,
      nowMs,
    });
    const isAlreadyLive = effectiveStatus === "published";
    const canCancel =
      !isAlreadyLive &&
      (t.status === "scheduled" ||
        t.status === "pending" ||
        ((platform === "youtube" || platform === "facebook") &&
          t.status === "published" &&
          isSafelyFuture));

    return {
      taskId: t.id,
      platform,
      channelName: acc?.account_name || "Channel",
      status: t.status,
      scheduledPublishAt: effectiveScheduledAt,
      willDeleteRemote: Boolean(
        canCancel &&
          (platform === "youtube" || platform === "facebook") &&
          t.platform_video_id
      ),
      canCancel,
      skipReason: isAlreadyLive
        ? "Already published live; will not delete external video."
        : !canCancel
        ? `Status '${t.status}' cannot be safely cancelled (or release is <60s away).`
        : undefined,
    };
  });

  if (dryRun) {
    return {
      dryRun: true,
      draftId: input.draftId,
      affectedTasks: preview,
      note: "Preview only. Re-run with dryRun: false to cancel eligible unposted drops.",
    };
  }

  const warnings: string[] = [];
  let cancelledCount = 0;
  let hadSkippedOrFailed = false;
  const targetTaskIds = new Set(targetTasks.map((t) => t.id));

  for (const task of targetTasks) {
    const info = preview.find((p) => p.taskId === task.id)!;
    if (!info.canCancel) {
      hadSkippedOrFailed = true;
      if (info.skipReason) warnings.push(`${info.channelName}: ${info.skipReason}`);
      continue;
    }

    let remoteDeleteFailed = false;
    if (info.platform === "youtube" && task.platform_video_id) {
      try {
        const ytToken = await getValidAccessToken(task.social_account_id, userId);
        const delRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(
            task.platform_video_id
          )}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${ytToken}` },
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (!delRes.ok && delRes.status !== 404) {
          remoteDeleteFailed = true;
          warnings.push(
            `YouTube (${info.channelName}): Could not delete scheduled video remotely (kept in Calendar so it is not hidden).`
          );
        }
      } catch (err) {
        remoteDeleteFailed = true;
        warnings.push(
          `YouTube (${info.channelName}): ${
            err instanceof Error ? redactSecretText(err.message, 120) : "Delete failed"
          } (kept in Calendar).`
        );
      }
    } else if (info.platform === "facebook" && task.platform_video_id) {
      try {
        const { accessToken } = await getValidMetaToken(
          task.social_account_id,
          "facebook",
          userId
        );
        const delRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            task.platform_video_id
          )}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (!delRes.ok && delRes.status !== 404) {
          remoteDeleteFailed = true;
          warnings.push(
            `Facebook (${info.channelName}): Could not delete scheduled video remotely (kept in Calendar so it is not hidden).`
          );
        }
      } catch (err) {
        remoteDeleteFailed = true;
        warnings.push(
          `Facebook (${info.channelName}): ${
            err instanceof Error ? redactSecretText(err.message, 120) : "Delete failed"
          } (kept in Calendar).`
        );
      }
    }
    if (remoteDeleteFailed) {
      hadSkippedOrFailed = true;
      continue;
    }

    const { data: cancelledRows, error: cancelErr } = await admin
      .from("publish_tasks")
      .update({
        status: "cancelled",
        completed_at: new Date().toISOString(),
      })
      .eq("id", task.id)
      .eq("user_id", userId)
      .in("status", ["scheduled", "pending", "published"])
      .select("id");

    if (cancelErr || !cancelledRows || cancelledRows.length === 0) {
      hadSkippedOrFailed = true;
      warnings.push(
        `${info.channelName}: Task started publishing concurrently and was not cancelled.`
      );
      continue;
    }

    cancelledCount += 1;
    if (task.storage_path) {
      await cleanupStorageIfUnused(admin, task.storage_path, task.id);
    }
  }

  const remainingTasks = activeTasks.filter((t) => !targetTaskIds.has(t.id));
  if (cancelledCount > 0 && !hadSkippedOrFailed && (!isSingleTask || remainingTasks.length === 0)) {
    await admin
      .from("video_drafts")
      .update({
        scheduled_publish_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.draftId)
      .eq("user_id", userId);
  }

  return {
    dryRun: false,
    draftId: input.draftId,
    cancelledCount,
    warnings,
  };
}

/**
 * 8. Deletes a non-live scheduled bulk batch (`mcp:delete`).
 * Defaults `dryRun: true`. When `dryRun: false`, requires `confirmText: "delete"`.
 * Strictly enforces: `liveTaskCount === 0`, `inFlightTaskCount === 0`, `scheduledTaskCount > 0`.
 * Preserves History titles & timestamps by clearing `scheduled_publish_at` and `batch_id`.
 */
export async function deleteScheduledBatchForUser(
  userId: string,
  input: {
    batchKey: string;
    dryRun?: boolean;
    confirmText?: string;
  }
) {
  if (!isValidBatchKey(input.batchKey)) {
    throw new Error("Invalid batchKey format.");
  }

  const dryRun = input.dryRun !== false; // default true!
  const batch = await getScheduledBatchByKeyForUser(userId, input.batchKey);
  if (!batch) {
    throw new Error("Batch not found or already deleted.");
  }

  if (batch.liveTaskCount > 0) {
    throw new Error("Only non-live scheduled batches can be deleted.");
  }
  if (batch.inFlightTaskCount > 0) {
    throw new Error(
      "Cannot delete batch while videos are actively uploading or publishing."
    );
  }
  if (batch.scheduledTaskCount === 0) {
    throw new Error("Only scheduled batches can be deleted.");
  }

  if (dryRun) {
    return {
      dryRun: true,
      batchKey: batch.batchKey,
      batchTitle: batch.title,
      totalVideos: batch.totalVideos,
      scheduledTaskCount: batch.scheduledTaskCount,
      failedTaskCount: batch.failedTaskCount,
      canDelete: batch.canDelete,
      videos: batch.items.map((i) => ({
        draftId: i.draftId,
        title: i.title,
        scheduledPublishAt: i.scheduledPublishAt,
        taskCount: i.tasks.length,
      })),
      note: 'Preview only. To execute, call again with dryRun: false and confirmText: "delete".',
    };
  }

  if (
    typeof input.confirmText !== "string" ||
    input.confirmText.trim().toLowerCase() !== "delete"
  ) {
    throw new Error(
      'Confirmation required: pass confirmText: "delete" when dryRun is false.'
    );
  }

  const admin = createAdminClient();
  const warnings: string[] = [];
  let cancelledCount = 0;
  let removedDraftsCount = 0;
  let skippedInFlightCount = 0;

  for (const item of batch.items) {
    if (item.tasks.some((t) => t.isInFlight)) {
      skippedInFlightCount += 1;
      warnings.push(`"${item.title}": skipped because publishing is in progress.`);
      continue;
    }

    const { data: dbTasks } = await admin
      .from("publish_tasks")
      .select(
        "id, status, platform_video_id, storage_path, social_account_id, scheduled_publish_at, social_accounts ( platform, account_name ), video_drafts ( scheduled_publish_at )"
      )
      .eq("draft_id", item.draftId)
      .eq("user_id", userId)
      .neq("status", "cancelled");

    let hadConcurrentClaim = false;

    for (const dbTask of dbTasks || []) {
      const acc = unwrapSingle<{ platform: string; account_name: string }>(
        dbTask.social_accounts
      );
      const draftMeta = unwrapSingle<{ scheduled_publish_at: string | null }>(
        dbTask.video_drafts
      );
      const platform = (acc?.platform as Platform) || "youtube";
      const accountName = acc?.account_name || "Channel";
      const effectiveScheduledAt =
        dbTask.scheduled_publish_at ||
        draftMeta?.scheduled_publish_at ||
        item.scheduledPublishAt ||
        null;
      const scheduledMs = effectiveScheduledAt
        ? new Date(effectiveScheduledAt).getTime()
        : NaN;
      const isSafelyFutureScheduled =
        !Number.isNaN(scheduledMs) && scheduledMs > Date.now() + 60_000;
      const effectiveStatus = resolveEffectiveTaskStatus({
        status: dbTask.status,
        platform,
        scheduledPublishAt: effectiveScheduledAt,
      });

      if (effectiveStatus === "published") continue;

      const isUnpostedCancelable =
        dbTask.status === "scheduled" ||
        dbTask.status === "pending" ||
        ((platform === "youtube" || platform === "facebook") &&
          dbTask.status === "published" &&
          isSafelyFutureScheduled);

      if (isUnpostedCancelable) {
        let remoteDeleteFailed = false;
        if (platform === "youtube" && dbTask.platform_video_id) {
          try {
            const ytToken = await getValidAccessToken(dbTask.social_account_id, userId);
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
              remoteDeleteFailed = true;
              warnings.push(
                `YouTube (${accountName}): Could not delete scheduled video "${item.title}" remotely.`
              );
            }
          } catch (err) {
            remoteDeleteFailed = true;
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
              userId
            );
            const delRes = await fetch(
              `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
                dbTask.platform_video_id
              )}`,
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${accessToken}` },
                signal: AbortSignal.timeout(15_000),
              }
            );
            if (!delRes.ok && delRes.status !== 404) {
              remoteDeleteFailed = true;
              warnings.push(
                `Facebook (${accountName}): Could not delete scheduled video "${item.title}" remotely.`
              );
            }
          } catch (err) {
            remoteDeleteFailed = true;
            warnings.push(
              `Facebook (${accountName}): ${
                err instanceof Error ? redactSecretText(err.message, 120) : "Delete failed"
              }`
            );
          }
        }
        if (remoteDeleteFailed) {
          hadConcurrentClaim = true;
          continue;
        }

        const { data: cancelledRows, error: cancelErr } = await admin
          .from("publish_tasks")
          .update({
            status: "cancelled",
            completed_at: new Date().toISOString(),
          })
          .eq("id", dbTask.id)
          .eq("user_id", userId)
          .in("status", ["scheduled", "pending", "published"])
          .select("id");

        if (cancelErr || !cancelledRows || cancelledRows.length === 0) {
          hadConcurrentClaim = true;
          skippedInFlightCount += 1;
          warnings.push(
            `${accountName}: "${item.title}" started publishing concurrently and was not cancelled.`
          );
          continue;
        }
        cancelledCount += 1;

        if (dbTask.storage_path) {
          await cleanupStorageIfUnused(admin, dbTask.storage_path, dbTask.id);
        }
      }
    }

    if (hadConcurrentClaim) continue;

    if (item.scheduledPublishAt) {
      await admin
        .from("publish_tasks")
        .update({ scheduled_publish_at: item.scheduledPublishAt })
        .eq("draft_id", item.draftId)
        .eq("user_id", userId)
        .is("scheduled_publish_at", null);
    }

    const { error: detachErr } = await admin
      .from("video_drafts")
      .update({
        scheduled_publish_at: null,
        batch_id: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.draftId)
      .eq("user_id", userId);

    if (detachErr) {
      warnings.push(`"${item.title}": could not clear batch entry (${detachErr.message}).`);
    } else {
      removedDraftsCount += 1;
    }
  }

  return {
    dryRun: false,
    batchKey: batch.batchKey,
    batchTitle: batch.title,
    cancelledCount,
    removedDraftsCount,
    skippedInFlightCount,
    warnings,
  };
}
