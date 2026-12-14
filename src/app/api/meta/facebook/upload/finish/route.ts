import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import {
  parseBody,
  facebookFinishSchema,
  validateFacebookScheduleWindow,
} from "@/lib/validation/schemas";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import { assertHostnameResolvesPublicly } from "@/lib/security/url-safety";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const META_GRAPH_VERSION = "v21.0";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:fb_finish`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(facebookFinishSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const {
      socialAccountId,
      uploadSessionId,
      videoId,
      hostedVideoUrl,
      title,
      description,
      scheduledPublishAt,
      taskId,
    } = parsed.data;

    let cleanHostedUrl: string | null = null;
    if (hostedVideoUrl) {
      try {
        cleanHostedUrl = normalizeHostedVideoUrl(hostedVideoUrl).normalizedUrl;
        await assertHostnameResolvesPublicly(new URL(cleanHostedUrl).hostname);
      } catch (urlErr: unknown) {
        const msg =
          urlErr instanceof Error && urlErr.message
            ? urlErr.message
            : "Hosted Video URL failed security validation.";
        return NextResponse.json({ error: msg }, { status: 400 });
      }
    }

    if (scheduledPublishAt) {
      const fbWin = validateFacebookScheduleWindow(scheduledPublishAt);
      if (!fbWin.valid) {
        return NextResponse.json({ error: fbWin.error }, { status: 400 });
      }
    }

    // 1. Retrieve decrypted Page Access Token (scoped to user + facebook)
    const { accessToken, account } = await getValidMetaToken(
      socialAccountId,
      "facebook",
      user.id
    );
    const pageId = account.platform_account_id;

    // 2. Determine scheduling timestamp if requested
    const isScheduled = Boolean(scheduledPublishAt);
    let scheduledUnixTime: number | undefined;

    if (isScheduled && scheduledPublishAt) {
      const scheduledDate = new Date(scheduledPublishAt);
      if (!isNaN(scheduledDate.getTime())) {
        scheduledUnixTime = Math.floor(scheduledDate.getTime() / 1000);
      }
    }

    // 3. Finalize upload session or publish directly via verified Hosted Video URL (`file_url`)
    const finishUrl = cleanHostedUrl
      ? `https://graph-video.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`
      : `https://graph.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`;

    const finishPayload: Record<string, any> = cleanHostedUrl
      ? {
          file_url: cleanHostedUrl,
          title: title?.slice(0, 255) || "Untitled Video",
          description: description?.slice(0, 5000) || "",
          published: !isScheduled,
        }
      : {
          upload_phase: "finish",
          upload_session_id: uploadSessionId,
          title: title?.slice(0, 255) || "Untitled Video",
          description: description?.slice(0, 5000) || "",
          published: !isScheduled,
        };

    if (scheduledUnixTime) {
      finishPayload.scheduled_publish_time = scheduledUnixTime;
    }

    const res = await fetch(finishUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(finishPayload),
      signal: AbortSignal.timeout(30_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Facebook video finalization failed (${res.status})`,
        httpStatus: res.status,
        stage: "fb_finish",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    const serverVideoId =
      typeof data?.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(data.id)
        ? data.id
        : undefined;
    const finalVideoId = serverVideoId || videoId || undefined;
    const videoUrl = finalVideoId
      ? `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(finalVideoId)}`
      : undefined;

    // 4. Update task record in Supabase (scoped to authenticated user)
    if (taskId && finalVideoId) {
      const scheduledIso =
        isScheduled && scheduledPublishAt && !isNaN(new Date(scheduledPublishAt).getTime())
          ? new Date(scheduledPublishAt).toISOString()
          : null;
      const isFutureScheduled =
        Boolean(scheduledIso) && new Date(scheduledIso!).getTime() > Date.now();

      await supabase
        .from("publish_tasks")
        .update({
          status: isFutureScheduled ? "scheduled" : "published",
          progress_percent: 100,
          platform_video_id: finalVideoId,
          platform_video_url: videoUrl,
          error_message: null,
          error_code: null,
          error_stage: null,
          error_details: null,
          ...(isFutureScheduled
            ? { scheduled_publish_at: scheduledIso }
            : { completed_at: new Date().toISOString() }),
        })
        .eq("id", taskId)
        .eq("user_id", user.id);
    }

    return NextResponse.json({
      success: true,
      videoId: finalVideoId,
      videoUrl,
    });
  } catch (err) {
    console.error("Error finalizing Facebook video upload:", err);
    return NextResponse.json(
      { error: "Failed to finalize Facebook video upload" },
      { status: 500 }
    );
  }
}
