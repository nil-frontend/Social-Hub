import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { parseBody, youtubeInitiateSchema } from "@/lib/validation/schemas";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const YOUTUBE_RESUMABLE_UPLOAD_INIT_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_INIT, `user:${user.id}:yt_init`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(youtubeInitiateSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const {
      socialAccountId,
      title,
      description,
      privacyStatus,
      madeForKids,
      tags,
      categoryId,
      scheduledPublishAt,
      fileSize,
      mimeType,
    } = parsed.data;

    // 1. Verify channel belongs to authenticated user
    const { data: account, error: accountError } = await supabase
      .from("social_accounts")
      .select("id, platform, account_name")
      .eq("id", socialAccountId)
      .eq("user_id", user.id)
      .single();

    if (accountError || !account || account.platform !== "youtube") {
      return NextResponse.json(
        { error: "YouTube account not found or access denied." },
        { status: 404 }
      );
    }

    // 2. Obtain fresh, unexpired access token (re-verifying user ownership)
    const accessToken = await getValidAccessToken(socialAccountId, user.id);

    // 3. Construct YouTube Data API v3 metadata payload
    const isScheduled = Boolean(scheduledPublishAt);
    if (isScheduled && scheduledPublishAt) {
      const schedMs = new Date(scheduledPublishAt).getTime();
      if (Number.isNaN(schedMs) || schedMs <= Date.now()) {
        return NextResponse.json(
          { error: "Scheduled release time must be in the future." },
          { status: 400 }
        );
      }
    }
    const videoStatus: Record<string, any> = {
      privacyStatus: isScheduled ? "private" : privacyStatus,
      selfDeclaredMadeForKids: Boolean(madeForKids),
    };

    if (isScheduled && scheduledPublishAt) {
      videoStatus.publishAt = new Date(scheduledPublishAt).toISOString();
    }

    const videoSnippet = {
      title: title.slice(0, 100), // Max 100 chars
      description: description.slice(0, 5000), // Max 5000 chars
      tags: Array.isArray(tags) ? tags.slice(0, 50) : [],
      categoryId: String(categoryId),
    };

    // 4. Determine canonical origin for CORS support in Google Resumable Upload
    const clientOrigin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);

    // 5. Request Resumable Upload Session URI from Google with Origin header for CORS
    const initResponse = await fetch(YOUTUBE_RESUMABLE_UPLOAD_INIT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileSize),
        "X-Upload-Content-Type": mimeType,
        Origin: clientOrigin,
      },
      body: JSON.stringify({
        snippet: videoSnippet,
        status: videoStatus,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!initResponse.ok) {
      const errorText = await initResponse.text();
      console.error("YouTube Resumable Upload init failed:", initResponse.status, errorText);
      let googleMessage = `YouTube upload initialization failed (${initResponse.status}).`;
      try {
        const parsed = JSON.parse(errorText);
        if (parsed?.error?.message) {
          googleMessage = String(parsed.error.message).slice(0, 200);
        }
      } catch {
        // Keep safe generic message
      }
      return NextResponse.json(
        { error: googleMessage },
        { status: initResponse.status >= 400 && initResponse.status < 600 ? initResponse.status : 502 }
      );
    }

    // Extract the direct Google session URI from the Location response header
    const uploadUrl = initResponse.headers.get("location");

    if (!uploadUrl) {
      return NextResponse.json(
        { error: "Google did not return an upload session location header." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      uploadUrl,
      socialAccountId,
      channelName: account.account_name,
    });
  } catch (error: any) {
    console.error("Error in /api/youtube/upload/initiate:", error);
    return NextResponse.json(
      { error: "Failed to initiate YouTube upload session." },
      { status: 500 }
    );
  }
}
