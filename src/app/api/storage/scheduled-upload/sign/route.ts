import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { parseBody, signedUploadSchema } from "@/lib/validation/schemas";
import { rateLimitExceededResponse } from "@/lib/rate-limit";
import { createScheduledVideoSignedUploadForUser } from "@/lib/storage/create-signed-upload";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(signedUploadSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const result = await createScheduledVideoSignedUploadForUser(
      auth.user.id,
      parsed.data
    );

    if (!result.ok) {
      if (result.rateLimit) {
        return rateLimitExceededResponse(result.rateLimit);
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      signedUrl: result.signedUrl,
      token: result.token,
      path: result.path,
    });
  } catch (err) {
    console.error("Error signing storage upload URL:", err);
    return NextResponse.json(
      { error: "Internal error signing upload URL." },
      { status: 500 }
    );
  }
}
