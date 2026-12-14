import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { uuidSchema } from "@/lib/validation/schemas";
import { readBoundedFormData } from "@/lib/security/multipart";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const META_GRAPH_VERSION = "v21.0";
const MAX_CHUNK_BYTES = 10 * 1024 * 1024; // 10 MB per proxy chunk
const MAX_MULTIPART_BODY_BYTES = MAX_CHUNK_BYTES + 256 * 1024;

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_PROXY, `user:${user.id}:fb_transfer`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const bounded = await readBoundedFormData(request, MAX_MULTIPART_BODY_BYTES);
    if (!bounded.ok) {
      return bounded.response;
    }
    const formData = bounded.formData;
    const rawAccountId = ((formData.get("socialAccountId") as string) || "").trim();
    const uploadSessionId = ((formData.get("uploadSessionId") as string) || "").trim();
    const startOffset = ((formData.get("startOffset") as string) || "0").trim();
    const chunk = formData.get("video_file_chunk") as File | null;

    const accountParse = uuidSchema.safeParse(rawAccountId);
    if (!accountParse.success) {
      return NextResponse.json({ error: "Invalid socialAccountId." }, { status: 400 });
    }

    if (!uploadSessionId || !/^[a-zA-Z0-9_-]{1,128}$/.test(uploadSessionId)) {
      return NextResponse.json({ error: "Invalid uploadSessionId." }, { status: 400 });
    }

    if (!/^\d{1,16}$/.test(startOffset)) {
      return NextResponse.json({ error: "Invalid startOffset." }, { status: 400 });
    }

    if (!chunk || !(chunk instanceof File) || chunk.size <= 0 || chunk.size > MAX_CHUNK_BYTES) {
      return NextResponse.json(
        { error: "Video chunk must be between 1 byte and 10 MB." },
        { status: 400 }
      );
    }

    // 1. Retrieve decrypted Page Access Token (scoped to user + facebook)
    const { accessToken, account } = await getValidMetaToken(
      accountParse.data,
      "facebook",
      user.id
    );
    const pageId = account.platform_account_id;

    // 2. Transfer chunk to Facebook Graph API
    const transferUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`;

    const fbFormData = new FormData();
    fbFormData.append("upload_phase", "transfer");
    fbFormData.append("upload_session_id", uploadSessionId);
    fbFormData.append("start_offset", startOffset);
    fbFormData.append("video_file_chunk", chunk, "chunk.mp4");

    const res = await fetch(transferUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: fbFormData,
      signal: AbortSignal.timeout(30_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(accountParse.data, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Facebook video chunk transfer failed (${res.status})`,
        httpStatus: res.status,
        stage: "fb_transfer",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    return NextResponse.json({
      startOffset: data.start_offset,
      endOffset: data.end_offset,
    });
  } catch (err: any) {
    console.error("Error transferring Facebook video chunk:", err);
    return NextResponse.json(
      { error: "Failed to transfer Facebook video chunk." },
      { status: 500 }
    );
  }
}
