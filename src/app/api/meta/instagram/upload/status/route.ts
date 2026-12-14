import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import {
  getValidMetaToken,
  buildMetaErrorJsonPayload,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";
import { parseBody, instagramStatusSchema } from "@/lib/validation/schemas";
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

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_PROXY, `user:${user.id}:ig_status`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(instagramStatusSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, containerId } = parsed.data;

    const { accessToken } = await getValidMetaToken(
      socialAccountId,
      "instagram",
      user.id
    );

    const statusUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(containerId)}?fields=status_code,status`;

    const res = await fetch(statusUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(12_000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errPayload = buildMetaErrorJsonPayload({
        errResponse: data,
        fallbackMessage: `Failed to check Instagram container status (${res.status})`,
        httpStatus: res.status,
        stage: "ig_immediate_status",
      });
      return NextResponse.json(errPayload, { status: res.status });
    }

    return NextResponse.json({
      statusCode: data.status_code, // "FINISHED" | "IN_PROGRESS" | "ERROR" | "EXPIRED"
      status: data.status,
    });
  } catch (err: any) {
    console.error("Error polling Instagram container status:", err);
    return NextResponse.json(
      { error: "Failed to check Instagram container status." },
      { status: 500 }
    );
  }
}
