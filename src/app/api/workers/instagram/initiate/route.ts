import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getMetaTokenAdmin,
  formatMetaApiError,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import {
  assertHostnameResolvesPublicly,
  validateSafeStoragePath,
} from "@/lib/security/url-safety";

const META_GRAPH_VERSION = "v21.0";

interface ClaimedInitiateTask {
  id: string;
  user_id: string;
  draft_id: string | null;
  social_account_id: string;
  storage_path: string | null;
  hosted_video_url: string | null;
  caption: string | null;
  scheduled_publish_at: string;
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
          throw new Error(
            formatMetaApiError(data, `Instagram container initiation failed (${res.status})`)
          );
        }

        // 3. Save container_id & schedule Job B check in ~45 seconds
        await admin
          .from("publish_tasks")
          .update({
            container_id: data.id,
            next_retry_at: new Date(Date.now() + 45_000).toISOString(),
            error_message: null,
          })
          .eq("id", task.id);

        results.push({ taskId: task.id, status: "container_created", detail: data.id });
      } catch (taskErr: any) {
        const message = taskErr?.message || "Instagram scheduled initiation failed.";
        console.error(`[Worker IG Initiate] Task ${task.id} failed:`, message);

        const { data: curRow } = await admin
          .from("publish_tasks")
          .select("retry_count")
          .eq("id", task.id)
          .maybeSingle();
        const exhaustedRetries = (curRow?.retry_count ?? 0) >= 10;

        await admin
          .from("publish_tasks")
          .update({
            status: "failed",
            error_message: message,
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
  } catch (err: any) {
    console.error("[Worker IG Initiate] Fatal error:", err);
    return NextResponse.json({ error: err?.message || "Worker initiate failed" }, { status: 500 });
  }
}
