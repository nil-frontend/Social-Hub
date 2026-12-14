import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getMetaTokenAdmin,
  parseMetaErrorDetails,
  deactivateMetaAccountIfRevoked,
  type MetaErrorDetails,
} from "@/lib/meta/token-manager";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";

const META_GRAPH_VERSION = "v21.0";
const MAX_ENCODING_RETRIES = 10;

class WorkerPublishError extends Error {
  errorCode: string;
  metaDetails: MetaErrorDetails | null;
  containerStatusCode?: string;

  constructor(
    message: string,
    opts: {
      errorCode: string;
      metaDetails?: MetaErrorDetails | null;
      containerStatusCode?: string;
    }
  ) {
    super(message);
    this.errorCode = opts.errorCode;
    this.metaDetails = opts.metaDetails ?? null;
    this.containerStatusCode = opts.containerStatusCode;
  }
}

interface ClaimedPublishTask {
  id: string;
  user_id: string;
  draft_id: string | null;
  social_account_id: string;
  storage_path: string | null;
  container_id: string;
  retry_count: number;
}

/**
 * Job B: Checks container encoding status. If FINISHED, publishes via media_publish
 * and cleans up temp storage. If IN_PROGRESS, re-queues +30s.
 */
export async function POST(request: NextRequest) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized worker call" }, { status: 401 });
  }

  const admin = createAdminClient();
  const results: { taskId: string; status: string; detail?: string }[] = [];

  try {
    const { data: claimed, error: claimErr } = await admin.rpc(
      "claim_due_instagram_publish_tasks",
      { p_limit: 5 }
    );

    if (claimErr) {
      console.error("[Worker IG Publish] Claim RPC failed:", claimErr);
      return NextResponse.json({ error: claimErr.message }, { status: 500 });
    }

    const tasks = (claimed || []) as ClaimedPublishTask[];

    for (const task of tasks) {
      try {
        const { accessToken, account } = await getMetaTokenAdmin(
          task.social_account_id,
          task.user_id
        );
        const igUserId = account.platform_account_id;

        // 1. Check container status
        const statusUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(task.container_id)}?fields=status_code,status`;
        const statusRes = await fetch(statusUrl, {
          method: "GET",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(15_000),
        });
        const statusData = await statusRes.json().catch(() => ({}));

        if (!statusRes.ok) {
          await deactivateMetaAccountIfRevoked(task.social_account_id, statusData);
          const metaDetails = parseMetaErrorDetails(
            statusData,
            `Status poll failed (${statusRes.status})`,
            statusRes.status
          );
          throw new WorkerPublishError(metaDetails.formattedMessage, {
            errorCode: metaDetails.code
              ? `META_${metaDetails.code}`
              : `IG_STATUS_HTTP_${statusRes.status}`,
            metaDetails,
          });
        }

        const code = statusData.status_code as string;

        if (code === "IN_PROGRESS") {
          if (task.retry_count >= MAX_ENCODING_RETRIES) {
            throw new WorkerPublishError(
              "Instagram video encoding timed out after maximum retries.",
              { errorCode: "IG_ENCODING_TIMEOUT", containerStatusCode: code }
            );
          }
          await admin
            .from("publish_tasks")
            .update({
              retry_count: task.retry_count + 1,
              next_retry_at: new Date(Date.now() + 30_000).toISOString(),
            })
            .eq("id", task.id);

          results.push({ taskId: task.id, status: "requeued_encoding" });
          continue;
        }

        if (code === "PUBLISHED") {
          await admin
            .from("publish_tasks")
            .update({
              status: "published",
              progress_percent: 100,
              error_message: null,
              error_code: null,
              error_stage: null,
              error_details: null,
              completed_at: new Date().toISOString(),
            })
            .eq("id", task.id);

          await cleanupStorageIfUnused(admin, task.storage_path, task.id);
          results.push({ taskId: task.id, status: "published", detail: "already_published" });
          continue;
        }

        if (code === "ERROR" || code === "EXPIRED") {
          throw new WorkerPublishError(
            `Instagram media container ${code}: ${statusData.status || "Rejected"}`,
            {
              errorCode: `IG_CONTAINER_${code}`,
              containerStatusCode: code,
            }
          );
        }

        // 2. If FINISHED, publish container immediately
        if (code === "FINISHED") {
          const publishUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${igUserId}/media_publish`;
          const pubRes = await fetch(publishUrl, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ creation_id: task.container_id }),
            signal: AbortSignal.timeout(20_000),
          });
          const pubData = await pubRes.json().catch(() => ({}));

          if (!pubRes.ok || !pubData?.id) {
            await deactivateMetaAccountIfRevoked(task.social_account_id, pubData);
            const metaDetails = parseMetaErrorDetails(
              pubData,
              `Instagram media_publish failed (${pubRes.status})`,
              pubRes.status
            );
            throw new WorkerPublishError(metaDetails.formattedMessage, {
              errorCode: metaDetails.code
                ? `META_${metaDetails.code}`
                : `IG_PUBLISH_HTTP_${pubRes.status}`,
              metaDetails,
              containerStatusCode: code,
            });
          }

          const mediaId = pubData.id as string;
          const mediaUrl = `https://www.instagram.com/p/${encodeURIComponent(mediaId)}/`;

          await admin
            .from("publish_tasks")
            .update({
              status: "published",
              progress_percent: 100,
              platform_video_id: mediaId,
              platform_video_url: mediaUrl,
              error_message: null,
              error_code: null,
              error_stage: null,
              error_details: null,
              completed_at: new Date().toISOString(),
            })
            .eq("id", task.id);

          await cleanupStorageIfUnused(admin, task.storage_path, task.id);
          results.push({ taskId: task.id, status: "published", detail: mediaId });
          continue;
        }

        // 3. Fallback for unrecognized container statuses so tasks never spin forever
        if (task.retry_count >= MAX_ENCODING_RETRIES) {
          throw new WorkerPublishError(
            `Instagram container remained in unrecognized state (${code || "unknown"}).`,
            {
              errorCode: "IG_CONTAINER_UNKNOWN_TIMEOUT",
              containerStatusCode: code || "unknown",
            }
          );
        }

        await admin
          .from("publish_tasks")
          .update({
            retry_count: task.retry_count + 1,
            next_retry_at: new Date(Date.now() + 30_000).toISOString(),
          })
          .eq("id", task.id);

        results.push({ taskId: task.id, status: "requeued_unknown_state", detail: code || "unknown" });
      } catch (taskErr: unknown) {
        const message =
          taskErr instanceof Error && taskErr.message
            ? taskErr.message
            : "Instagram scheduled publish failed.";
        const errorCode =
          taskErr instanceof WorkerPublishError
            ? taskErr.errorCode
            : "IG_PUBLISH_FAILED";
        const metaDetails =
          taskErr instanceof WorkerPublishError ? taskErr.metaDetails : null;
        const containerStatusCode =
          taskErr instanceof WorkerPublishError ? taskErr.containerStatusCode : undefined;

        console.error(`[Worker IG Publish] Task ${task.id} failed (${errorCode}):`, message);

        const exhaustedRetries = task.retry_count >= MAX_ENCODING_RETRIES;
        const detailsPayload = sanitizeErrorDetails({
          stage: "ig_publish",
          container_id: task.container_id,
          container_status_code: containerStatusCode ?? null,
          retry_count: task.retry_count,
          meta_code: metaDetails?.code ?? null,
          meta_subcode: metaDetails?.subcode ?? null,
          http_status: metaDetails?.httpStatus ?? null,
          fbtrace_id: metaDetails?.fbtraceId ?? null,
          user_title: metaDetails?.userTitle ?? null,
          user_msg: metaDetails?.userMsg ?? null,
          raw_message: metaDetails?.rawMessage ?? message,
          recorded_at: new Date().toISOString(),
        });

        await admin
          .from("publish_tasks")
          .update({
            status: "failed",
            next_retry_at: null,
            error_message: message,
            error_code: errorCode,
            error_stage: "ig_publish",
            error_details: detailsPayload,
            completed_at: new Date().toISOString(),
            ...(exhaustedRetries ? { storage_path: null } : {}),
          })
          .eq("id", task.id);

        if (exhaustedRetries) {
          await cleanupStorageIfUnused(admin, task.storage_path, task.id);
        }
        results.push({ taskId: task.id, status: "failed", detail: message });
      }
    }

    return NextResponse.json({ processed: tasks.length, results });
  } catch (err: unknown) {
    console.error("[Worker IG Publish] Fatal error:", err);
    return NextResponse.json({ error: "Worker publish failed" }, { status: 500 });
  }
}
