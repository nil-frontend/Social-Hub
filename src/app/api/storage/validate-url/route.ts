import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { parseBody, validateHostedUrlSchema } from "@/lib/validation/schemas";
import { probeHostedVideoUrl } from "@/lib/storage/probe-hosted-url";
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

    const rl = await checkRateLimit(RATE_LIMITS.URL_VALIDATE, `user:${user.id}`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(validateHostedUrlSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const result = await probeHostedVideoUrl(parsed.data.url);
    if (!result.valid) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (err: unknown) {
    console.error("Hosted URL validation failed:", err);
    return NextResponse.json(
      {
        valid: false,
        error:
          err instanceof Error && err.message
            ? err.message
            : "Could not reach URL within timeout. Check the link and sharing permissions.",
      },
      { status: 400 }
    );
  }
}
