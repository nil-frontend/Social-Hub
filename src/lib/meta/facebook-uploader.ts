export interface FacebookUploadOptions {
  videoFile: File;
  socialAccountId: string;
  metadata: {
    title: string;
    description: string;
    scheduledPublishAt?: string | null;
    hostedVideoUrl?: string | null;
  };
  taskId?: string;
  onProgress?: (percent: number, speedBytesPerSec: number) => void;
}

export interface FacebookUploadResult {
  videoId: string;
  videoUrl: string;
}

const CHUNK_SIZE = 4 * 1024 * 1024; // 4MB chunks for smooth progress and network stability

export async function uploadToFacebookPage(
  options: FacebookUploadOptions
): Promise<FacebookUploadResult> {
  const { videoFile, socialAccountId, metadata, taskId, onProgress } = options;
  const hostedUrl = metadata.hostedVideoUrl?.trim() || null;

  if (hostedUrl) {
    if (onProgress) {
      onProgress(65, 0);
    }

    const finishRes = await fetch("/api/meta/facebook/upload/finish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        socialAccountId,
        hostedVideoUrl: hostedUrl,
        title: metadata.title,
        description: metadata.description,
        scheduledPublishAt: metadata.scheduledPublishAt || null,
        taskId,
      }),
    });

    if (!finishRes.ok) {
      const errData = await finishRes.json().catch(() => ({}));
      throw new Error(errData.error || `Facebook finish failed with status ${finishRes.status}`);
    }

    const result = await finishRes.json();
    if (onProgress) {
      onProgress(100, 0);
    }

    return {
      videoId: result.videoId,
      videoUrl: result.videoUrl,
    };
  }

  const fileSize = videoFile.size;

  // 1. Initiate upload session
  const initRes = await fetch("/api/meta/facebook/upload/initiate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      socialAccountId,
      fileSize,
    }),
  });

  if (!initRes.ok) {
    const errData = await initRes.json().catch(() => ({}));
    throw new Error(errData.error || `Facebook initiate failed with status ${initRes.status}`);
  }

  const { uploadSessionId, videoId } = await initRes.json();

  // 2. Transfer chunks in sequence
  let startOffset = 0;
  let lastTime = Date.now();
  let lastBytes = 0;

  while (startOffset < fileSize) {
    const endOffset = Math.min(startOffset + CHUNK_SIZE, fileSize);
    const chunkBlob = videoFile.slice(startOffset, endOffset);

    const formData = new FormData();
    formData.append("socialAccountId", socialAccountId);
    formData.append("uploadSessionId", uploadSessionId);
    formData.append("startOffset", String(startOffset));
    formData.append("video_file_chunk", chunkBlob, "chunk.mp4");

    const transferRes = await fetch("/api/meta/facebook/upload/transfer", {
      method: "POST",
      body: formData,
    });

    if (!transferRes.ok) {
      const errData = await transferRes.json().catch(() => ({}));
      throw new Error(errData.error || `Facebook transfer failed at byte ${startOffset}`);
    }

    const now = Date.now();
    const timeDelta = (now - lastTime) / 1000;
    const bytesUploaded = endOffset;
    const speed = timeDelta > 0 ? (bytesUploaded - lastBytes) / timeDelta : 0;
    const percent = Math.min(Math.round((bytesUploaded / fileSize) * 95), 95);

    if (onProgress) {
      onProgress(percent, speed);
    }

    lastTime = now;
    lastBytes = bytesUploaded;
    startOffset = endOffset;
  }

  // 3. Finalize upload
  const finishRes = await fetch("/api/meta/facebook/upload/finish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      socialAccountId,
      uploadSessionId,
      videoId,
      title: metadata.title,
      description: metadata.description,
      scheduledPublishAt: metadata.scheduledPublishAt || null,
      taskId,
    }),
  });

  if (!finishRes.ok) {
    const errData = await finishRes.json().catch(() => ({}));
    throw new Error(errData.error || `Facebook finish failed with status ${finishRes.status}`);
  }

  const result = await finishRes.json();

  if (onProgress) {
    onProgress(100, 0);
  }

  return {
    videoId: result.videoId,
    videoUrl: result.videoUrl,
  };
}
