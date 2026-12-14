import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getMetaTokenAdmin,
  parseMetaErrorDetails,
  deactivateMetaAccountIfRevoked,
  type MetaErrorDetails,
} from "@/lib/meta/token-manager";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import {
  assertHostnameResolvesPublicly,
  validateSafeStoragePath,
} from "@/lib/security/url-safety";
import {
  inferPlatformErrorCode,
  sanitizeErrorDetails,
} from "@/lib/utils/error-sanitizer";

const META_GRAPH_VERSION = "v21.0";
const MAX_INITIATE_AUTO_RETRIES = 4;
const INITIATE_BACKOFF_MINUTES = [1, 2, 4, 8] as const;

interface ClaimedInitiateTask {
  id: string;
  user_id: string;
  draft_id: string | null;
  social_account_id: string;
  storage_path: string | null;
  hosted_video_url: string | null;
  caption: string | null;
  scheduled_publish_at: string;
  retry_count?: number;
}

class WorkerInitiateError extends Error {
  errorCode: string;
  isTransient: boolean;
  metaDetails: MetaErrorDetails | null;

  constructor(
    message: string,
    opts: {
      errorCode: string;
      isTransient: boolean;
      metaDetails?: MetaErrorDetails | null;
    }
  ) {
    super(message);
    this.errorCode = opts.errorCode;
    this.isTransient = opts.isTransient;
    this.metaDetails = opts.metaDetails ?? null;
  }
}

function classifyUnexpectedInitiateError(err: unknown): WorkerInitiateError {
  if (err instanceof WorkerInitiateError) return err;

  const message =
    err instanceof Error && err.message
      ? err.message
      : "Instagram scheduled initiation failed.";
  const lower = message.toLowerCase();
  const isTimeoutOrNet =
    (err instanceof Error && err.name === "AbortError") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("network") ||
    lower.includes("econnreset") ||
    lower.includes("etimedout") ||
    lower.includes("unexpected error") ||
    lower.includes("retry your request later") ||
    lower.includes("fetch failed");

  return new WorkerInitiateError(message, {
    errorCode: inferPlatformErrorCode("instagram", message),
    isTransient: isTimeoutOrNet,
    metaDetails: null,
  });
}

/**
 * Job A: Claims due scheduled Instagram tasks, creates a signed Storage URL,
 * creates an Instagram Reels media container via video_url, and saves container_id.
 */
export async function POST(request: NextRequest) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized worker call" }, { status: 401 });
  }

  const admin = createAdminClient();
  const results: { taskId: string; status: string; detail?: string }[] = [];

  try {
    const { data: claimed, error: claimErr } = await admin.rpc(
      "claim_due_instagram_initiate_tasks",
      { p_limit: 5 }
    );

    if (claimErr) {
      console.error("[Worker IG Initiate] Claim RPC failed:", claimErr);
      return NextResponse.json({ error: claimErr.message }, { status: 500 });
    }

    const tasks = (claimed || []) as ClaimedInitiateTask[];

    for (const task of tasks) {
      try {
        const { accessToken, account } = await getMetaTokenAdmin(
          task.social_account_id,
          task.user_id
        );
        const igUserId = account.platform_account_id;

        // 1. Resolve direct video URL: re-validated Hosted URL OR 1-hour Storage signed URL
        let videoSourceUrl = task.hosted_video_url?.trim() || "";

        if (videoSourceUrl) {
          const normalized = normalizeHostedVideoUrl(videoSourceUrl);
          await assertHostnameResolvesPublicly(new URL(normalized.normalizedUrl).hostname);
          videoSourceUrl = normalized.normalizedUrl;
        } else {
          if (!task.storage_path || !validateSafeStoragePath(task.storage_path, task.user_id)) {
            throw new Error("Missing or invalid storage_path for scheduled Instagram video.");
          }

          const { data: signedData, error: signErr } = await admin.storage
            .from("scheduled-videos")
            .createSignedUrl(task.storage_path, 3600);

          if (signErr || !signedData?.signedUrl) {
            throw new Error(
              signErr?.message || "Failed to generate signed URL for scheduled video."
            );
          }

          videoSourceUrl = signedData.signedUrl;
        }

        // 2. Create Reels container on Instagram Graph API using video_url
        const containerUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${igUserId}/media`;
        const res = await fetch(containerUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            media_type: "REELS",
            video_url: videoSourceUrl,
            caption: (task.caption || "").slice(0, 2200),
            share_to_feed: true,
          }),
          signal: AbortSignal.timeout(20_000),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data?.id) {
          await deactivateMetaAccountIfRevoked(task.social_account_id, data);
          const metaDetails = parseMetaErrorDetails(
            data,
            `Instagram container initiation failed (${res.status})`,
            res.status
          );
          const errorCode = metaDetails.code
            ? `META_${metaDetails.code}`
            : `IG_HTTP_${res.status}`;
          throw new WorkerInitiateError(metaDetails.formattedMessage, {
            errorCode,
            isTransient: metaDetails.isTransient,
            metaDetails,
          });
        }

        // 3. Save container_id & clear previous attempt error telemetry
        await admin
          .from("publish_tasks")
          .update({
            container_id: data.id,
            next_retry_at: new Date(Date.now() + 45_000).toISOString(),
            error_message: null,
            error_code: null,
            error_stage: null,
            error_details: null,
          })
          .eq("id", task.id);

        results.push({ taskId: task.id, status: "container_created", detail: data.id });
      } catch (taskErr: unknown) {
        const classified = classifyUnexpectedInitiateError(taskErr);
        const currentRetries = Math.max(0, Number(task.retry_count ?? 0));
        const shouldAutoRetry =
          classified.isTransient && currentRetries < MAX_INITIATE_AUTO_RETRIES;

        console.error(
          `[Worker IG Initiate] Task ${task.id} attempt #${currentRetries + 1} failed (${classified.errorCode}):`,
          classified.message
        );

        const detailsPayload = sanitizeErrorDetails({
          stage: "ig_initiate",
          attempt: currentRetries + 1,
          source_type: task.hosted_video_url ? "hosted_url" : "storage",
          is_transient: classified.isTransient,
          meta_code: classified.metaDetails?.code ?? null,
          meta_subcode: classified.metaDetails?.subcode ?? null,
          meta_type: classified.metaDetails?.type ?? null,
          http_status: classified.metaDetails?.httpStatus ?? null,
          fbtrace_id: classified.metaDetails?.fbtraceId ?? null,
          user_title: classified.metaDetails?.userTitle ?? null,
          user_msg: classified.metaDetails?.userMsg ?? null,
          raw_message: classified.metaDetails?.rawMessage ?? classified.message,
          recorded_at: new Date().toISOString(),
        });

        if (shouldAutoRetry) {
          const backoffMinutes =
            INITIATE_BACKOFF_MINUTES[
              Math.min(currentRetries, INITIATE_BACKOFF_MINUTES.length - 1)
            ];
          const nextRetryCount = currentRetries + 1;
          const retryAt = new Date(Date.now() + backoffMinutes * 60_000).toISOString();

          await admin
            .from("publish_tasks")
            .update({
              status: "scheduled",
              container_id: null,
              retry_count: nextRetryCount,
              next_retry_at: retryAt,
              error_message: `Attempt ${nextRetryCount}/${MAX_INITIATE_AUTO_RETRIES + 1} paused (${classified.message}) — auto-retrying in ${backoffMinutes}m.`,
              error_code: classified.errorCode,
              error_stage: "ig_initiate",
              error_details: detailsPayload,
            })
            .eq("id", task.id);

          results.push({
            taskId: task.id,
            status: "requeued_backoff",
            detail: `retry_${nextRetryCount}_in_${backoffMinutes}m`,
          });
          continue;
        }

        const exhaustedManualCap = currentRetries >= 10;

        await admin
          .from("publish_tasks")
          .update({
            status: "failed",
            next_retry_at: null,
            error_message: classified.message,
            error_code: classified.errorCode,
            error_stage: "ig_initiate",
            error_details: {
              ...(detailsPayload || {}),
              auto_retries_exhausted: classified.isTransient,
            },
            completed_at: new Date().toISOString(),
            ...(exhaustedManualCap ? { storage_path: null } : {}),
          })
          .eq("id", task.id);

        if (exhaustedManualCap) {
          await cleanupStorageIfUnused(admin, task.storage_path, task.id);
        }
        results.push({ taskId: task.id, status: "failed", detail: classified.message });
      }
    }

    return NextResponse.json({ processed: tasks.length, results });
  } catch (err: unknown) {
    console.error("[Worker IG Initiate] Fatal error:", err);
    return NextResponse.json({ error: "Worker initiate failed" }, { status: 500 });
  }
}
