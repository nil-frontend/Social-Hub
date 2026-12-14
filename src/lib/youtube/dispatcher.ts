import { ResumableUploader } from "@/lib/youtube/resumable-uploader";
import { uploadToFacebookPage } from "@/lib/meta/facebook-uploader";
import { uploadToInstagramReels } from "@/lib/meta/instagram-uploader";
import { uploadScheduledVideoToStorage } from "@/lib/storage/scheduled-uploader";
import { SUPABASE_FREE_FILE_LIMIT_BYTES } from "@/lib/storage/hosted-url";
import { validateFacebookScheduleWindow } from "@/lib/validation/schemas";
import { createPublishTasks, updatePublishTask } from "@/app/actions/tasks";
import {
  formatYouTubePayload,
  formatFacebookPayload,
  formatInstagramPayload,
} from "@/lib/ai/metadata-transformer";
import { inferPlatformErrorCode, sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
import {
  PlatformApiError,
  parsePlatformErrorResponse,
  runWithTransientRetry,
} from "@/lib/utils/upload-retry";
import type { SocialAccount } from "@/types/database";

export interface ChannelUploadProgress {
  channelId: string;
  taskId?: string;
  channelName: string;
  avatarUrl: string | null;
  platform?: "youtube" | "facebook" | "instagram";
  status: "pending" | "initiating" | "uploading" | "thumbnail" | "scheduled" | "published" | "failed";
  percentage: number;
  speedBytesPerSec: number;
  videoId?: string;
  videoUrl?: string;
  playlistWarning?: string;
  error?: string;
  errorCode?: string;
  errorStage?: string;
}

export type ProgressListener = (progressMap: Record<string, ChannelUploadProgress>) => void;

export interface MultiChannelDispatchConfig {
  videoFile: File;
  thumbnailFile?: File | null;
  targetChannels: SocialAccount[];
  metadata: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
    privacyStatus: "public" | "unlisted" | "private";
    madeForKids: boolean;
    scheduledPublishAt?: string | null;
    hostedVideoUrl?: string | null;
    draftId?: string | null;
    youtubePlaylistByChannel?: Record<string, string>;
  };
  onProgress: ProgressListener;
}

/**
 * Orchestrates multi-platform broadcast uploading across YouTube channels, Facebook Pages,
 * and Instagram accounts simultaneously with per-channel progress and error isolation.
 */
export async function dispatchMultiChannelUpload(
  config: MultiChannelDispatchConfig
): Promise<void> {
  const { videoFile, thumbnailFile, targetChannels, metadata, onProgress } = config;

  // Initialize in-memory progress map for all target channels
  const progressMap: Record<string, ChannelUploadProgress> = {};
  for (const channel of targetChannels) {
    progressMap[channel.id] = {
      channelId: channel.id,
      channelName: channel.account_name,
      avatarUrl: channel.account_avatar_url,
      platform: channel.platform as "youtube" | "facebook" | "instagram",
      status: "pending",
      percentage: 0,
      speedBytesPerSec: 0,
    };
  }
  onProgress({ ...progressMap });

  // 1. Create task records in Supabase to track publishing telemetry
  const { tasks, error: taskCreateError } = await createPublishTasks({
    draftId: metadata.draftId || null,
    channelIds: targetChannels.map((c) => c.id),
  });

  if (taskCreateError || tasks.length === 0) {
    const errMsg = taskCreateError || "Could not create publishing tasks.";
    for (const channel of targetChannels) {
      progressMap[channel.id].status = "failed";
      progressMap[channel.id].error = errMsg;
    }
    onProgress({ ...progressMap });
    throw new Error(errMsg);
  }

  const taskIdMap: Record<string, string> = {};
  for (const t of tasks) {
    taskIdMap[t.social_account_id] = t.id;
  }

  // Deduplicate scheduled Supabase Storage upload across multiple scheduled IG channels
  let sharedIgStoragePromise: Promise<string> | null = null;
  const getOrUploadScheduledIgPath = (onProg: (p: number, s: number) => void) => {
    if (!sharedIgStoragePromise) {
      sharedIgStoragePromise = uploadScheduledVideoToStorage({
        videoFile,
        draftId: metadata.draftId || null,
        onProgress: onProg,
      }).then((res) => res.storagePath);
    }
    return sharedIgStoragePromise;
  };

  // Throttle DB progress syncs to once per 20% bucket (avoids flooding Server Actions during XHR)
  const createProgressBucketTracker = (id?: string) => {
    let lastBucket = -1;
    return (percent: number) => {
      if (!id) return;
      const bucket = Math.floor(percent / 20) * 20;
      if (bucket > lastBucket && bucket < 100) {
        lastBucket = bucket;
        void updatePublishTask(id, { progress_percent: bucket });
      }
    };
  };

  // 2. Upload to all target channels across platforms in parallel
  const uploadPromises = targetChannels.map(async (channel) => {
    const taskId = taskIdMap[channel.id];
    const syncProgressBucket = createProgressBucketTracker(taskId);
    progressMap[channel.id].taskId = taskId;

    try {
      progressMap[channel.id].status = "initiating";
      onProgress({ ...progressMap });

      // ROUTE A: YouTube Channel Upload
      if (channel.platform === "youtube") {
        const ytPayload = formatYouTubePayload({
          title: metadata.title,
          description: metadata.description,
          tags: metadata.tags,
        });

        const { uploadUrl } = await runWithTransientRetry(
          async () => {
            const initRes = await fetch("/api/youtube/upload/initiate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                socialAccountId: channel.id,
                title: ytPayload.title,
                description: ytPayload.description,
                tags: ytPayload.tags,
                categoryId: metadata.categoryId,
                privacyStatus: metadata.privacyStatus,
                madeForKids: metadata.madeForKids,
                scheduledPublishAt: metadata.scheduledPublishAt || null,
                fileSize: videoFile.size,
                mimeType: videoFile.type || "video/mp4",
              }),
            });

            if (!initRes.ok) {
              throw await parsePlatformErrorResponse(
                initRes,
                `Failed to initiate YouTube upload session (${initRes.status})`,
                "yt_initiate"
              );
            }

            return initRes.json();
          },
          { maxRetries: 2, baseDelayMs: 1500 }
        );

        progressMap[channel.id].status = "uploading";
        onProgress({ ...progressMap });

        if (taskId) {
          await updatePublishTask(taskId, {
            status: "uploading",
            progress_percent: 0,
          });
        }

        const uploader = new ResumableUploader();
        const result = await uploader.upload(
          videoFile,
          uploadUrl,
          (prog) => {
            progressMap[channel.id].percentage = prog.percentage;
            progressMap[channel.id].speedBytesPerSec = prog.speedBytesPerSec;
            onProgress({ ...progressMap });
            syncProgressBucket(prog.percentage);
          },
          taskId
        );

        const videoId = result.videoId;
        const videoUrl = result.videoUrl;

        // Custom thumbnail attachment
        if (thumbnailFile && videoId) {
          progressMap[channel.id].status = "thumbnail";
          onProgress({ ...progressMap });

          try {
            const thumbFormData = new FormData();
            thumbFormData.append("videoId", videoId);
            thumbFormData.append("socialAccountId", channel.id);
            thumbFormData.append("thumbnail", thumbnailFile);

            const thumbRes = await fetch("/api/youtube/thumbnail/set", {
              method: "POST",
              body: thumbFormData,
            });
            if (!thumbRes.ok) {
              console.warn(
                `Thumbnail upload returned HTTP ${thumbRes.status} for channel ${channel.account_name}`
              );
            }
          } catch (thumbErr) {
            console.warn(`Thumbnail upload failed for channel ${channel.account_name}:`, thumbErr);
          }
        }

        // Optional playlist assignment (non-fatal if YouTube rejects playlist insert)
        const selectedPlaylistId = metadata.youtubePlaylistByChannel?.[channel.id];
        if (selectedPlaylistId && videoId) {
          try {
            const plRes = await fetch("/api/youtube/playlists/add-video", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                socialAccountId: channel.id,
                playlistId: selectedPlaylistId,
                videoId,
              }),
            });
            if (!plRes.ok) {
              const plErr = await plRes.json().catch(() => ({}));
              progressMap[channel.id].playlistWarning =
                plErr?.error || "Uploaded, but could not add to selected playlist.";
            }
          } catch (plErr) {
            console.warn(`Playlist insertion failed for channel ${channel.account_name}:`, plErr);
            progressMap[channel.id].playlistWarning =
              "Uploaded, but adding to playlist failed.";
          }
        }

        const isScheduled = Boolean(metadata.scheduledPublishAt);
        const scheduledMs = metadata.scheduledPublishAt
          ? new Date(metadata.scheduledPublishAt).getTime()
          : NaN;
        const isStillFutureSchedule =
          isScheduled && Number.isFinite(scheduledMs) && scheduledMs > Date.now();
        const targetStatus = isStillFutureSchedule ? "scheduled" : "published";

        progressMap[channel.id].status = targetStatus;
        progressMap[channel.id].percentage = 100;
        progressMap[channel.id].videoId = videoId;
        progressMap[channel.id].videoUrl = videoUrl;
        onProgress({ ...progressMap });

        if (taskId) {
          await updatePublishTask(taskId, {
            status: targetStatus,
            progress_percent: 100,
            platform_video_id: videoId,
            platform_video_url: videoUrl,
            ...(isStillFutureSchedule && metadata.scheduledPublishAt
              ? { scheduled_publish_at: new Date(metadata.scheduledPublishAt).toISOString() }
              : { completed_at: new Date().toISOString() }),
          });
        }
      }

      // ROUTE B: Facebook Page Video / Reels Upload
      else if (channel.platform === "facebook") {
        if (metadata.scheduledPublishAt) {
          const fbWindow = validateFacebookScheduleWindow(metadata.scheduledPublishAt);
          if (!fbWindow.valid) {
            throw new Error(fbWindow.error || "Invalid Facebook schedule time.");
          }
        }

        progressMap[channel.id].status = "uploading";
        onProgress({ ...progressMap });

        if (taskId) {
          await updatePublishTask(taskId, {
            status: "uploading",
            progress_percent: 0,
          });
        }

        const fbPayload = formatFacebookPayload({
          title: metadata.title,
          description: metadata.description,
          tags: metadata.tags,
        });

        const fbResult = await uploadToFacebookPage({
          videoFile,
          socialAccountId: channel.id,
          metadata: {
            title: fbPayload.title,
            description: fbPayload.description,
            scheduledPublishAt: metadata.scheduledPublishAt,
            hostedVideoUrl: metadata.hostedVideoUrl || null,
          },
          taskId,
          onProgress: (percent, speed) => {
            progressMap[channel.id].percentage = percent;
            progressMap[channel.id].speedBytesPerSec = speed;
            onProgress({ ...progressMap });
            syncProgressBucket(percent);
          },
        });

        const isScheduled = Boolean(metadata.scheduledPublishAt);
        const scheduledMs = metadata.scheduledPublishAt
          ? new Date(metadata.scheduledPublishAt).getTime()
          : NaN;
        const isStillFutureSchedule =
          isScheduled && Number.isFinite(scheduledMs) && scheduledMs > Date.now();
        const targetStatus = isStillFutureSchedule ? "scheduled" : "published";

        progressMap[channel.id].status = targetStatus;
        progressMap[channel.id].percentage = 100;
        progressMap[channel.id].videoId = fbResult.videoId;
        progressMap[channel.id].videoUrl = fbResult.videoUrl;
        onProgress({ ...progressMap });

        if (taskId && isStillFutureSchedule && metadata.scheduledPublishAt) {
          await updatePublishTask(taskId, {
            status: "scheduled",
            progress_percent: 100,
            platform_video_id: fbResult.videoId,
            platform_video_url: fbResult.videoUrl,
            scheduled_publish_at: new Date(metadata.scheduledPublishAt).toISOString(),
          });
        }
      }

      // ROUTE C: Instagram Reels Upload (Immediate OR Scheduled via Storage + pg_cron)
      else if (channel.platform === "instagram") {
        const igPayload = formatInstagramPayload({
          title: metadata.title,
          description: metadata.description,
          tags: metadata.tags,
        });

        if (metadata.scheduledPublishAt) {
          if (!taskId) {
            throw new Error("Missing publish task ID for scheduled Instagram upload.");
          }

          progressMap[channel.id].status = "uploading";
          onProgress({ ...progressMap });

          await updatePublishTask(taskId, {
            status: "uploading",
            progress_percent: 0,
          });

          let storagePath: string | null = null;
          const hostedVideoUrl: string | null = metadata.hostedVideoUrl?.trim() || null;

          if (!hostedVideoUrl) {
            if (videoFile.size > SUPABASE_FREE_FILE_LIMIT_BYTES) {
              throw new Error(
                `"${videoFile.name}" exceeds 50 MB (Supabase Free cap) and has no Hosted Video URL — not scheduled on Instagram.`
              );
            }

            storagePath = await getOrUploadScheduledIgPath((percent, speed) => {
              progressMap[channel.id].percentage = percent;
              progressMap[channel.id].speedBytesPerSec = speed;
              onProgress({ ...progressMap });
            });
          } else {
            progressMap[channel.id].percentage = 65;
            onProgress({ ...progressMap });
          }

          await runWithTransientRetry(
            async () => {
              const scheduleRes = await fetch("/api/meta/instagram/schedule", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  socialAccountId: channel.id,
                  taskId,
                  storagePath,
                  hostedVideoUrl,
                  caption: igPayload.caption,
                  scheduledPublishAt: new Date(metadata.scheduledPublishAt!).toISOString(),
                }),
              });

              if (!scheduleRes.ok) {
                throw await parsePlatformErrorResponse(
                  scheduleRes,
                  `Failed to queue scheduled Instagram Reel (${scheduleRes.status})`,
                  "ig_schedule"
                );
              }
            },
            { maxRetries: 2, baseDelayMs: 1500 }
          );

          progressMap[channel.id].status = "scheduled";
          progressMap[channel.id].percentage = 100;
          progressMap[channel.id].speedBytesPerSec = 0;
          onProgress({ ...progressMap });
          return;
        }

        progressMap[channel.id].status = "uploading";
        onProgress({ ...progressMap });

        if (taskId) {
          await updatePublishTask(taskId, {
            status: "uploading",
            progress_percent: 0,
          });
        }

        const igResult = await uploadToInstagramReels({
          videoFile,
          socialAccountId: channel.id,
          metadata: {
            title: metadata.title,
            description: igPayload.caption,
            tags: metadata.tags || [],
            hostedVideoUrl: metadata.hostedVideoUrl || null,
          },
          taskId,
          onProgress: (percent, speed) => {
            progressMap[channel.id].percentage = percent;
            progressMap[channel.id].speedBytesPerSec = speed;
            onProgress({ ...progressMap });
            syncProgressBucket(percent);
          },
        });

        progressMap[channel.id].status = "published";
        progressMap[channel.id].percentage = 100;
        progressMap[channel.id].videoId = igResult.mediaId;
        progressMap[channel.id].videoUrl = igResult.mediaUrl;
        onProgress({ ...progressMap });
      }
    } catch (err: any) {
      const msg = err?.message || "Upload failed";
      const platformName = (channel.platform || "youtube") as string;
      const isPlatformErr = err instanceof PlatformApiError;
      const errCode =
        (isPlatformErr && err.errorCode) || inferPlatformErrorCode(platformName, msg);
      const errStage = (isPlatformErr && err.errorStage) || `${platformName}_dispatch`;
      const extraDetails = isPlatformErr && err.errorDetails ? err.errorDetails : {};

      console.error(`Upload failed for channel ${channel.account_name}:`, msg);
      progressMap[channel.id].status = "failed";
      progressMap[channel.id].error = msg;
      progressMap[channel.id].errorCode = errCode;
      progressMap[channel.id].errorStage = errStage;
      onProgress({ ...progressMap });

      if (taskId) {
        await updatePublishTask(taskId, {
          status: "failed",
          error_message: msg,
          error_code: errCode,
          error_stage: errStage,
          error_details: sanitizeErrorDetails({
            ...extraDetails,
            stage: errStage,
            platform: platformName,
            channel_name: channel.account_name,
            raw_message: String(msg).slice(0, 500),
            recorded_at: new Date().toISOString(),
          }),
        });
      }
    }
  });

  await Promise.all(uploadPromises);
}
