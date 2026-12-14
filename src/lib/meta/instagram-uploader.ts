import {
  PlatformApiError,
  parsePlatformErrorResponse,
  runWithTransientRetry,
} from "@/lib/utils/upload-retry";

export interface InstagramUploadOptions {
  videoFile: File;
  socialAccountId: string;
  metadata: {
    title: string;
    description: string;
    tags: string[];
    hostedVideoUrl?: string | null;
  };
  taskId?: string;
  onProgress?: (percent: number, speedBytesPerSec: number, statusMessage?: string) => void;
}

export interface InstagramUploadResult {
  mediaId: string;
  mediaUrl: string;
}

export async function uploadToInstagramReels(
  options: InstagramUploadOptions
): Promise<InstagramUploadResult> {
  const { videoFile, socialAccountId, metadata, taskId, onProgress } = options;
  const fileSize = videoFile.size;

  // Build Instagram caption with title, description, and hashtags
  const hashtags = metadata.tags
    .map((t) => (t.startsWith("#") ? t : `#${t.replace(/\s+/g, "")}`))
    .join(" ");

  const captionParts = [metadata.title, metadata.description, hashtags].filter(Boolean);
  const caption = captionParts.join("\n\n");

  // 1. Create Reels Container (retries transient Meta / network errors)
  const { containerId, uploadUrl, mode } = await runWithTransientRetry(
    async () => {
      const initRes = await fetch("/api/meta/instagram/upload/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          socialAccountId,
          caption,
          hostedVideoUrl: metadata.hostedVideoUrl?.trim() || null,
        }),
      });

      if (!initRes.ok) {
        throw await parsePlatformErrorResponse(
          initRes,
          `Instagram container creation failed (${initRes.status})`,
          "ig_immediate_initiate"
        );
      }

      return initRes.json();
    },
    { maxRetries: 2, baseDelayMs: 2000 }
  );

  if (!containerId || (mode !== "hosted_url" && !uploadUrl)) {
    throw new PlatformApiError("Instagram did not return a valid upload container URI.", {
      errorCode: "IG_MISSING_CONTAINER",
      errorStage: "ig_immediate_initiate",
      isTransient: false,
    });
  }

  if (mode === "hosted_url") {
    if (onProgress) {
      onProgress(65, 0, "Hosted video submitted. Instagram is fetching video...");
    }
  } else {
    if (onProgress) {
      onProgress(10, 0, "Container created. Streaming video bytes...");
    }

    // 2. Stream video bytes to Meta rupload endpoint (retries once on transient network/5xx error)
    await runWithTransientRetry(
      () =>
        new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", uploadUrl);
          xhr.setRequestHeader("offset", "0");
          xhr.setRequestHeader("file_size", String(fileSize));
          xhr.setRequestHeader("Content-Type", "application/octet-stream");

          let lastTime = Date.now();
          let lastLoaded = 0;

          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && onProgress) {
              const now = Date.now();
              const timeDelta = (now - lastTime) / 1000;
              const speed = timeDelta > 0 ? (event.loaded - lastLoaded) / timeDelta : 0;
              // Map upload progress from 10% to 85%
              const percent = 10 + Math.round((event.loaded / event.total) * 75);
              onProgress(percent, speed, "Uploading video stream to Instagram...");

              lastTime = now;
              lastLoaded = event.loaded;
            }
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              const isTransient =
                xhr.status >= 500 || xhr.status === 429 || xhr.status === 408;
              reject(
                new PlatformApiError(
                  `Instagram byte stream failed with HTTP ${xhr.status}: ${xhr.responseText}`,
                  {
                    errorCode: `IG_RUPLOAD_HTTP_${xhr.status}`,
                    errorStage: "ig_immediate_stream",
                    isTransient,
                    httpStatus: xhr.status,
                  }
                )
              );
            }
          };

          xhr.onerror = () =>
            reject(
              new PlatformApiError("Network error during Instagram video streaming.", {
                errorCode: "IG_STREAM_NETWORK",
                errorStage: "ig_immediate_stream",
                isTransient: true,
              })
            );
          xhr.send(videoFile);
        }),
      { maxRetries: 1, baseDelayMs: 2000 }
    );
  }

  if (onProgress) {
    onProgress(88, 0, "Instagram processing video container...");
  }

  // 3. Poll container readiness until FINISHED (resilient to brief network/5xx blips)
  let isReady = false;
  let attempts = 0;
  const maxAttempts = mode === "hosted_url" || fileSize > 50 * 1024 * 1024 ? 60 : 35; // Up to 180s for large/hosted Reels

  while (!isReady && attempts < maxAttempts) {
    await new Promise((r) => setTimeout(r, 3000));
    attempts++;

    try {
      const statusRes = await fetch("/api/meta/instagram/upload/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          socialAccountId,
          containerId,
        }),
      });

      if (statusRes.ok) {
        const statusData = await statusRes.json().catch(() => ({}));
        const code = statusData.statusCode;

        if (code === "FINISHED") {
          isReady = true;
          break;
        } else if (code === "ERROR" || code === "EXPIRED") {
          throw new PlatformApiError(
            `Instagram media processing failed: ${statusData.status || code}`,
            {
              errorCode: `IG_CONTAINER_${code}`,
              errorStage: "ig_immediate_status",
              isTransient: false,
            }
          );
        }
      } else if (statusRes.status >= 400 && statusRes.status < 500 && statusRes.status !== 429) {
        throw await parsePlatformErrorResponse(
          statusRes,
          `Instagram container status check failed (${statusRes.status})`,
          "ig_immediate_status"
        );
      }
    } catch (pollErr) {
      if (pollErr instanceof PlatformApiError && !pollErr.isTransient) {
        throw pollErr;
      }
      // Continue polling on transient 5xx or browser network hiccup until maxAttempts
    }

    if (onProgress) {
      onProgress(88 + Math.min(attempts, 8), 0, "Instagram encoding Reel...");
    }
  }

  if (!isReady) {
    throw new PlatformApiError(
      "Instagram Reel processing timed out. The video may still finish shortly.",
      {
        errorCode: "IG_ENCODING_TIMEOUT",
        errorStage: "ig_immediate_status",
        isTransient: true,
      }
    );
  }

  if (onProgress) {
    onProgress(97, 0, "Publishing Reel to feed...");
  }

  // 4. Publish Container (retries transient Meta code 2 / 5xx after FINISHED)
  const publishData = await runWithTransientRetry(
    async () => {
      const publishRes = await fetch("/api/meta/instagram/upload/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          socialAccountId,
          containerId,
          taskId,
        }),
      });

      if (!publishRes.ok) {
        throw await parsePlatformErrorResponse(
          publishRes,
          `Instagram Reel publishing failed (${publishRes.status})`,
          "ig_immediate_publish"
        );
      }

      return publishRes.json();
    },
    { maxRetries: 2, baseDelayMs: 2000 }
  );

  if (onProgress) {
    onProgress(100, 0, "Published!");
  }

  return {
    mediaId: publishData.mediaId,
    mediaUrl: publishData.mediaUrl,
  };
}
