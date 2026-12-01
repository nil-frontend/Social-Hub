import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getValidMetaToken,
  formatMetaApiError,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { parseBody, instagramInitiateSchema } from "@/lib/validation/schemas";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const META_GRAPH_VERSION = "v21.0";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:ig_init`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(instagramInitiateSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, caption, scheduledPublishAt } = parsed.data;

    if (scheduledPublishAt) {
      return NextResponse.json(
        {
          error:
            "Instagram Reels cannot be scheduled via immediate container upload. Use the scheduled storage queue instead.",
        },
        { status: 400 }
      );
    }

    // 1. Retrieve decrypted Instagram access token (scoped to user + instagram)
    const { accessToken, account } = await getValidMetaToken(
      socialAccountId,
      "instagram",
      user.id
    );
    const igUserId = account.platform_account_id;

    // 2. Create Instagram Reels container on Graph API
    const containerUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${igUserId}/media`;

    const res = await fetch(containerUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        media_type: "REELS",
        upload_type: "resumable",
        caption: caption.slice(0, 2200), // Max 2200 chars for Instagram
        share_to_feed: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = await res.json();

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errorMsg = formatMetaApiError(
        data,
        `Instagram Reel container creation failed (${res.status})`
      );
      return NextResponse.json({ error: errorMsg }, { status: res.status });
    }

    return NextResponse.json({
      containerId: data.id,
      uploadUrl: data.uri,
      igUserId,
    });
  } catch (err: any) {
    console.error("Error creating Instagram Reel container:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to create Instagram Reel container" },
      { status: 500 }
    );
  }
}
