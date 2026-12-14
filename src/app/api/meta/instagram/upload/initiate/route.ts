import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { parseBody, instagramInitiateSchema } from "@/lib/validation/schemas";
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

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:ig_init`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(instagramInitiateSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, caption, scheduledPublishAt, hostedVideoUrl } = parsed.data;

    if (scheduledPublishAt) {
      return NextResponse.json(
        {
          error:
            "Instagram Reels cannot be scheduled via immediate container upload. Use the scheduled storage queue instead.",
        },
        { status: 400 }
      );
    }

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

    // 1. Retrieve decrypted Instagram access token (scoped to user + instagram)
    const { accessToken, account } = await getValidMetaToken(
      socialAccountId,
      "instagram",
      user.id
    );
    const igUserId = account.platform_account_id;

    // 2. Create Instagram Reels container on Graph API
    const containerUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${igUserId}/media`;
    const containerBody = cleanHostedUrl
      ? {
          media_type: "REELS",
          video_url: cleanHostedUrl,
          caption: caption.slice(0, 2200),
          share_to_feed: true,
        }
      : {
          media_type: "REELS",
          upload_type: "resumable",
          caption: caption.slice(0, 2200), // Max 2200 chars for Instagram
          share_to_feed: true,
        };

    const res = await fetch(containerUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(containerBody),
      signal: AbortSignal.timeout(20_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Instagram Reel container creation failed (${res.status})`,
        httpStatus: res.status,
        stage: "ig_immediate_initiate",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    return NextResponse.json({
      containerId: data.id,
      uploadUrl: data.uri || null,
      mode: cleanHostedUrl ? "hosted_url" : "resumable",
      igUserId,
    });
  } catch (err: any) {
    console.error("Error creating Instagram Reel container:", err);
    return NextResponse.json(
      { error: "Failed to create Instagram Reel container." },
      { status: 500 }
    );
  }
}
