import { PlatformApiError } from "@/lib/utils/upload-retry";

export interface UploadProgress {
  percentage: number;
  loaded: number;
  total: number;
  speedBytesPerSec: number;
}

export type ProgressCallback = (progress: UploadProgress) => void;

export interface UploadResult {
  videoId: string;
  videoUrl: string;
  rawResponse: Record<string, any>;
}

/**
 * ResumableUploader handles client-side direct-to-Google streaming
 * for YouTube video uploads using XMLHttpRequest.
 * 
 * Streams bytes directly to Google's upload session URI, bypassing the application
 * server completely and supporting files up to several gigabytes.
 */
export class ResumableUploader {
  private xhr: XMLHttpRequest | null = null;
  private isAborted: boolean = false;
  private lastLoaded: number = 0;
  private lastTime: number = 0;
  private lastSpeed: number = 0;

  /**
   * Uploads a video file directly to the Google Resumable Session URI.
   */
  public upload(
    file: File,
    uploadUrl: string,
    onProgress?: ProgressCallback,
    taskId?: string
  ): Promise<UploadResult> {
    this.isAborted = false;
    this.lastLoaded = 0;
    this.lastTime = Date.now();
    this.lastSpeed = 0;

    return new Promise<UploadResult>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      this.xhr = xhr;

      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", file.type || "video/mp4");

      // Track byte-level progress
      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = (event: ProgressEvent) => {
          if (event.lengthComputable) {
            const now = Date.now();
            const timeDiff = (now - this.lastTime) / 1000; // in seconds

            if (timeDiff > 0.5) {
              const loadedDiff = event.loaded - this.lastLoaded;
              this.lastSpeed = Math.max(0, Math.round(loadedDiff / timeDiff));
              this.lastLoaded = event.loaded;
              this.lastTime = now;
            }

            const percentage = Math.min(
              100,
              Math.max(0, Math.round((event.loaded / event.total) * 100))
            );

            onProgress({
              percentage,
              loaded: event.loaded,
              total: event.total,
              speedBytesPerSec: this.lastSpeed,
            });
          }
        };
      }

      xhr.onload = () => {
        if (this.isAborted) {
          reject(new Error("Upload was cancelled."));
          return;
        }

        // Google returns HTTP 200 or 201 upon successful upload completion
        if (xhr.status === 200 || xhr.status === 201) {
          try {
            const response = JSON.parse(xhr.responseText);
            const videoId = typeof response?.id === "string" ? response.id : "";
            if (!videoId) {
              reject(new Error("Upload finished but YouTube response omitted video ID."));
              return;
            }
            const videoUrl = `https://youtu.be/${encodeURIComponent(videoId)}`;

            if (onProgress) {
              onProgress({
                percentage: 100,
                loaded: file.size,
                total: file.size,
                speedBytesPerSec: 0,
              });
            }

            resolve({
              videoId,
              videoUrl,
              rawResponse: response,
            });
          } catch (parseError) {
            reject(new Error("Upload finished but failed to parse YouTube response."));
          }
        } else if (xhr.status === 308) {
          // 308 Resume Incomplete (partial chunk saved, waiting for remaining bytes)
          reject(new Error("Upload incomplete (HTTP 308). Chunk resume required."));
        } else {
          let errorMessage = `Google upload failed with status ${xhr.status}`;
          let ytReason: string | undefined;
          try {
            const errObj = JSON.parse(xhr.responseText);
            if (errObj.error?.message) {
              errorMessage = errObj.error.message;
            }
            ytReason = errObj.error?.errors?.[0]?.reason;
          } catch {
            if (xhr.responseText) {
              errorMessage = xhr.responseText.slice(0, 200);
            }
          }
          reject(
            new PlatformApiError(errorMessage, {
              errorCode: ytReason
                ? `YT_${String(ytReason).toUpperCase()}`
                : `YT_UPLOAD_HTTP_${xhr.status}`,
              errorStage: "yt_resumable_put",
              isTransient: xhr.status >= 500 || xhr.status === 429 || xhr.status === 408,
              httpStatus: xhr.status,
              errorDetails: {
                stage: "yt_resumable_put",
                reason: ytReason || null,
                http_status: xhr.status,
              },
            })
          );
        }
      };

      xhr.onerror = async () => {
        if (this.isAborted) {
          reject(new Error("Upload was cancelled."));
          return;
        }

        // If the upload transferred 90%+ or all bytes, verify completion with Google
        if (this.lastLoaded >= file.size * 0.9) {
          try {
            const verifyRes = await fetch("/api/youtube/upload/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                uploadUrl,
                fileSize: file.size,
                taskId,
              }),
            });

            if (verifyRes.ok) {
              const verifyJson = await verifyRes.json();
              if (verifyJson.verified && verifyJson.videoId) {
                if (onProgress) {
                  onProgress({
                    percentage: 100,
                    loaded: file.size,
                    total: file.size,
                    speedBytesPerSec: 0,
                  });
                }

                resolve({
                  videoId: verifyJson.videoId,
                  videoUrl: verifyJson.videoUrl,
                  rawResponse: verifyJson,
                });
                return;
              }
            }
          } catch (verifyErr) {
            console.warn("Upload verification failed:", verifyErr);
          }
        }

        reject(new Error("Network connection error during video upload."));
      };

      xhr.onabort = () => {
        reject(new Error("Upload was cancelled."));
      };

      xhr.ontimeout = () => {
        reject(new Error("Network timeout during video upload."));
      };

      // Stream file directly to Google
      xhr.send(file);
    });
  }

  /**
   * Cancels the active upload stream.
   */
  public abort(): void {
    this.isAborted = true;
    if (this.xhr) {
      this.xhr.abort();
      this.xhr = null;
    }
  }
}
