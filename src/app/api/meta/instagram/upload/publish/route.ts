import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { parseBody, instagramPublishSchema } from "@/lib/validation/schemas";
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

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:ig_publish`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(instagramPublishSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, containerId, taskId } = parsed.data;

    const { accessToken, account } = await getValidMetaToken(
      socialAccountId,
      "instagram",
      user.id
    );
    const igUserId = account.platform_account_id;

    // Call media_publish endpoint
    const publishUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${igUserId}/media_publish`;

    const res = await fetch(publishUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        creation_id: containerId,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Instagram Reel publication failed (${res.status})`,
        httpStatus: res.status,
        stage: "ig_immediate_publish",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    const mediaId = typeof data?.id === "string" ? data.id : undefined;
    const mediaUrl = mediaId
      ? `https://www.instagram.com/p/${encodeURIComponent(mediaId)}/`
      : undefined;

    // Update task record in Supabase (scoped to authenticated user)
    if (taskId && mediaId) {
      await supabase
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
        .eq("id", taskId)
        .eq("user_id", user.id);
    }

    return NextResponse.json({
      success: true,
      mediaId,
      mediaUrl,
    });
  } catch (err: any) {
    console.error("Error publishing Instagram Reel:", err);
    return NextResponse.json(
      { error: "Failed to publish Instagram Reel." },
      { status: 500 }
    );
  }
}
