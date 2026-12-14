import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { parseBody, facebookInitiateSchema } from "@/lib/validation/schemas";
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

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:fb_init`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(facebookInitiateSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, fileSize } = parsed.data;

    // 1. Retrieve decrypted Page Access Token (scoped to authenticated user + facebook)
    const { accessToken, account } = await getValidMetaToken(
      socialAccountId,
      "facebook",
      user.id
    );
    const pageId = account.platform_account_id;

    // 2. Initiate Resumable Upload session on Facebook Graph API
    const initUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`;

    const res = await fetch(initUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        upload_phase: "start",
        file_size: fileSize,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Facebook video upload initialization failed (${res.status})`,
        httpStatus: res.status,
        stage: "fb_initiate",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    return NextResponse.json({
      uploadSessionId: data.upload_session_id,
      videoId: data.video_id,
      startOffset: data.start_offset || "0",
      endOffset: data.end_offset,
      pageId,
    });
  } catch (err: any) {
    console.error("Error initiating Facebook video upload session:", err);
    return NextResponse.json(
      { error: "Failed to initiate Facebook upload session." },
      { status: 500 }
    );
  }
}
