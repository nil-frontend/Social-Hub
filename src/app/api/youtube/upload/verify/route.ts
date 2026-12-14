import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { parseBody, youtubeVerifySchema } from "@/lib/validation/schemas";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_PROXY, `user:${user.id}:yt_verify`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(youtubeVerifySchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { uploadUrl, fileSize, taskId } = parsed.data;

    // Query Google's resumable session status by sending Content-Range: bytes */fileSize
    const googleRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Length": "0",
        "Content-Range": `bytes */${fileSize || 0}`,
      },
      signal: AbortSignal.timeout(12_000),
    });

    // Google returns HTTP 200 or 201 when the video upload has finished successfully
    if (googleRes.status === 200 || googleRes.status === 201) {
      const data = await googleRes.json().catch(() => null);
      const videoId = typeof data?.id === "string" ? data.id : undefined;
      const videoUrl = videoId ? `https://youtu.be/${videoId}` : undefined;

      // Update task record in Supabase (scoped to authenticated user)
      if (taskId && videoId) {
        const { data: taskRow } = await supabase
          .from("publish_tasks")
          .select("id, status, scheduled_publish_at, social_accounts(platform), video_drafts(scheduled_publish_at)")
          .eq("id", taskId)
          .eq("user_id", user.id)
          .single();

        const platform = (taskRow?.social_accounts as { platform?: string } | null)?.platform;
        if (taskRow && taskRow.status !== "published" && (!platform || platform === "youtube")) {
          const draftRelation = taskRow.video_drafts as
            | { scheduled_publish_at?: string | null }
            | { scheduled_publish_at?: string | null }[]
            | null
            | undefined;
          const draftScheduledAt = Array.isArray(draftRelation)
            ? draftRelation[0]?.scheduled_publish_at
            : draftRelation?.scheduled_publish_at;
          const scheduledAt = taskRow.scheduled_publish_at || draftScheduledAt || null;
          const isFutureScheduled =
            Boolean(scheduledAt) && new Date(scheduledAt!).getTime() > Date.now();

          await supabase
            .from("publish_tasks")
            .update({
              status: isFutureScheduled ? "scheduled" : "published",
              progress_percent: 100,
              platform_video_id: videoId,
              platform_video_url: videoUrl,
              error_message: null,
              error_code: null,
              error_stage: null,
              error_details: null,
              ...(isFutureScheduled
                ? { scheduled_publish_at: scheduledAt }
                : { completed_at: new Date().toISOString() }),
            })
            .eq("id", taskId)
            .eq("user_id", user.id);
        }
      }

      return NextResponse.json({
        verified: true,
        videoId,
        videoUrl,
      });
    }

    return NextResponse.json({
      verified: false,
      status: googleRes.status,
    });
  } catch (error) {
    console.error("Error verifying Google upload session:", error);
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}
