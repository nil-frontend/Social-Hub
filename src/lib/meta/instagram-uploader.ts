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

  // 1. Create Reels Container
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
    const errData = await initRes.json().catch(() => ({}));
    throw new Error(errData.error || `Instagram container creation failed (${initRes.status})`);
  }

  const { containerId, uploadUrl, mode } = await initRes.json();
  if (!containerId || (mode !== "hosted_url" && !uploadUrl)) {
    throw new Error("Instagram did not return a valid upload container URI.");
  }

  if (mode === "hosted_url") {
    if (onProgress) {
      onProgress(65, 0, "Hosted video submitted. Instagram is fetching video...");
    }
  } else {
    if (onProgress) {
      onProgress(10, 0, "Container created. Streaming video bytes...");
    }

    // 2. Stream video bytes to Meta rupload endpoint
    await new Promise<void>((resolve, reject) => {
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
          reject(new Error(`Instagram byte stream failed with HTTP ${xhr.status}: ${xhr.responseText}`));
        }
      };

      xhr.onerror = () => reject(new Error("Network error during Instagram video streaming."));
      xhr.send(videoFile);
    });
  }

  if (onProgress) {
    onProgress(88, 0, "Instagram processing video container...");
  }

  // 3. Poll container readiness until FINISHED
  let isReady = false;
  let attempts = 0;
  const maxAttempts = mode === "hosted_url" || fileSize > 50 * 1024 * 1024 ? 60 : 35; // Up to 180s for large/hosted Reels

  while (!isReady && attempts < maxAttempts) {
    await new Promise((r) => setTimeout(r, 3000));
    attempts++;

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
        throw new Error(`Instagram media processing failed: ${statusData.status || code}`);
      }
    } else if (statusRes.status >= 400 && statusRes.status < 500 && statusRes.status !== 429) {
      const errData = await statusRes.json().catch(() => ({}));
      throw new Error(
        errData?.error || `Instagram container status check failed (${statusRes.status})`
      );
    }

    if (onProgress) {
      onProgress(88 + Math.min(attempts, 8), 0, "Instagram encoding Reel...");
    }
  }

  if (!isReady) {
    throw new Error("Instagram Reel processing timed out. The video may still finish shortly.");
  }

  if (onProgress) {
    onProgress(97, 0, "Publishing Reel to feed...");
  }

  // 4. Publish Container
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
    const errData = await publishRes.json().catch(() => ({}));
    throw new Error(errData.error || `Instagram Reel publishing failed (${publishRes.status})`);
  }

  const publishData = await publishRes.json();

  if (onProgress) {
    onProgress(100, 0, "Published!");
  }

  return {
    mediaId: publishData.mediaId,
    mediaUrl: publishData.mediaUrl,
  };
}
