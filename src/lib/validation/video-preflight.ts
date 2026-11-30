export type SocialPlatform = "youtube" | "facebook" | "instagram";

export interface VideoMediaMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  aspectRatio: number;
  sizeBytes: number;
  mimeType: string;
}

export interface PreflightIssue {
  platform: SocialPlatform | "general";
  severity: "error" | "warning";
  message: string;
}

export interface PreflightValidationResult {
  valid: boolean;
  metadata: VideoMediaMetadata | null;
  errors: PreflightIssue[];
  warnings: PreflightIssue[];
}

const MAX_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB

/**
 * Reads video dimensions & duration in the browser using an off-screen <video> element.
 */
export function extractVideoMetadata(file: File): Promise<VideoMediaMetadata> {
  return new Promise((resolve) => {
    const fallback: VideoMediaMetadata = {
      durationSeconds: 0,
      width: 0,
      height: 0,
      aspectRatio: 0,
      sizeBytes: file.size,
      mimeType: file.type || "video/mp4",
    };

    if (typeof document === "undefined") {
      resolve(fallback);
      return;
    }

    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute("src");
      video.load();
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(fallback);
      }
    }, 3000);

    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      const durationSeconds = Number.isFinite(video.duration) ? video.duration : 0;
      const aspectRatio = width > 0 && height > 0 ? width / height : 0;
      cleanup();
      resolve({
        durationSeconds,
        width,
        height,
        aspectRatio,
        sizeBytes: file.size,
        mimeType: file.type || "video/mp4",
      });
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(fallback);
    };

    video.src = objectUrl;
  });
}

/**
 * Synchronous pre-flight validator when duration/width/height are already extracted by VideoDropzone.
 */
export function validatePreflightSync(params: {
  file: File;
  metadata?: { duration: number; width: number; height: number } | null;
  platforms: SocialPlatform[];
  isScheduled: boolean;
  scheduledDateTime: string;
}): PreflightValidationResult {
  const { file, metadata, platforms, isScheduled, scheduledDateTime } = params;
  const mediaMeta: VideoMediaMetadata = {
    durationSeconds: metadata?.duration || 0,
    width: metadata?.width || 0,
    height: metadata?.height || 0,
    aspectRatio:
      metadata && metadata.width > 0 && metadata.height > 0
        ? metadata.width / metadata.height
        : 0,
    sizeBytes: file.size,
    mimeType: file.type || "video/mp4",
  };
  return evaluatePreflightRules(file, mediaMeta, platforms, isScheduled, scheduledDateTime);
}

function evaluatePreflightRules(
  file: File,
  metadata: VideoMediaMetadata,
  platforms: SocialPlatform[],
  isScheduled: boolean,
  scheduledDateTime: string
): PreflightValidationResult {
  const errors: PreflightIssue[] = [];
  const warnings: PreflightIssue[] = [];

  if (file.size <= 0) {
    errors.push({
      platform: "general",
      severity: "error",
      message: "Selected video file is empty (0 bytes).",
    });
  } else if (file.size > MAX_VIDEO_BYTES) {
    errors.push({
      platform: "general",
      severity: "error",
      message: "Video exceeds the 1 GB maximum file limit.",
    });
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const isMp4OrMov =
    file.type === "video/mp4" ||
    file.type === "video/quicktime" ||
    ext === "mp4" ||
    ext === "mov";

  if (platforms.includes("instagram")) {
    if (isScheduled) {
      errors.push({
        platform: "instagram",
        severity: "error",
        message:
          "Instagram scheduling is guarded until background storage queue is enabled in Phase 12. Uncheck Instagram or publish immediately.",
      });
    }

    if (!isMp4OrMov) {
      warnings.push({
        platform: "instagram",
        severity: "warning",
        message: `Instagram Reels requires MP4 or MOV (H.264/AAC). "${ext || file.type}" may be rejected by Meta.`,
      });
    }

    if (metadata.durationSeconds > 0) {
      if (metadata.durationSeconds < 3) {
        errors.push({
          platform: "instagram",
          severity: "error",
          message: "Instagram Reels must be at least 3 seconds long.",
        });
      } else if (metadata.durationSeconds > 900) {
        errors.push({
          platform: "instagram",
          severity: "error",
          message: "Instagram Reels cannot exceed 15 minutes.",
        });
      }
    }

    if (metadata.width > 0 && metadata.height > 0 && metadata.width > metadata.height) {
      warnings.push({
        platform: "instagram",
        severity: "warning",
        message: `Video is landscape (${metadata.width}x${metadata.height}). Instagram Reels recommends 9:16 vertical video and may crop or reject wide clips.`,
      });
    }
  }

  if (platforms.includes("facebook") && isScheduled && scheduledDateTime) {
    const targetMs = new Date(scheduledDateTime).getTime();
    if (!isNaN(targetMs)) {
      const diffMs = targetMs - Date.now();
      if (diffMs < 10 * 60 * 1000) {
        errors.push({
          platform: "facebook",
          severity: "error",
          message: "Facebook requires scheduled videos to be at least 10 minutes in the future.",
        });
      } else if (diffMs > 30 * 24 * 60 * 60 * 1000) {
        errors.push({
          platform: "facebook",
          severity: "error",
          message: "Facebook native scheduling is limited to 30 days ahead.",
        });
      }
    }
  }

  if (isScheduled) {
    if (!scheduledDateTime) {
      errors.push({
        platform: "general",
        severity: "error",
        message: "Please choose a valid future release date and time.",
      });
    } else if (new Date(scheduledDateTime).getTime() <= Date.now()) {
      errors.push({
        platform: "general",
        severity: "error",
        message: "Scheduled release time must be in the future.",
      });
    }
  }

  return {
    valid: errors.length === 0,
    metadata,
    errors,
    warnings,
  };
}

/**
 * Validates selected video file & schedule date against all selected destination platforms.
 */
export async function validateDistributionPreflight(params: {
  file: File;
  platforms: SocialPlatform[];
  isScheduled: boolean;
  scheduledDateTime: string;
}): Promise<PreflightValidationResult> {
  const metadata = await extractVideoMetadata(params.file);
  return evaluatePreflightRules(
    params.file,
    metadata,
    params.platforms,
    params.isScheduled,
    params.scheduledDateTime
  );
}
