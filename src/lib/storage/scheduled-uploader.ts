export interface ScheduledStorageUploadResult {
  storagePath: string;
}

/**
 * Uploads a video file directly from the browser to Supabase Storage via a signed upload URL.
 * Bypasses Vercel's 4.5MB serverless payload limit and reports real-time progress.
 */
export async function uploadScheduledVideoToStorage(params: {
  videoFile: File;
  draftId?: string | null;
  onProgress?: (percent: number, speedBytesPerSec: number) => void;
}): Promise<ScheduledStorageUploadResult> {
  const { videoFile, draftId, onProgress } = params;

  const signRes = await fetch("/api/storage/scheduled-upload/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: videoFile.name,
      contentType: videoFile.type || "video/mp4",
      fileSize: videoFile.size,
      draftId: draftId || null,
    }),
  });

  if (!signRes.ok) {
    const err = await signRes.json().catch(() => ({}));
    throw new Error(err.error || `Failed to obtain storage upload URL (${signRes.status})`);
  }

  const { signedUrl, path } = await signRes.json();

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("Content-Type", videoFile.type || "video/mp4");

    let lastTime = Date.now();
    let lastLoaded = 0;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const now = Date.now();
        const deltaSec = (now - lastTime) / 1000;
        const speed = deltaSec > 0 ? (event.loaded - lastLoaded) / deltaSec : 0;
        const percent = Math.round((event.loaded / event.total) * 95);
        onProgress(percent, speed);
        lastTime = now;
        lastLoaded = event.loaded;
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100, 0);
        resolve();
      } else if (xhr.status === 413) {
        reject(
          new Error(
            "Video exceeds your Supabase Storage file size limit (50 MB on Supabase Free tier). Compress the video or upgrade Storage."
          )
        );
      } else {
        reject(new Error(`Storage upload failed (HTTP ${xhr.status}): ${xhr.responseText}`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error while uploading video to storage."));
    xhr.send(videoFile);
  });

  return { storagePath: path };
}
