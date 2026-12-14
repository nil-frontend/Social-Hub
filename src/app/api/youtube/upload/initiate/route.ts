import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { parseBody, youtubeInitiateSchema } from "@/lib/validation/schemas";
import { resolveTrustedRequestOrigin } from "@/lib/security/url-safety";
import { sanitizeYouTubeTags } from "@/lib/utils/tags";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const YOUTUBE_RESUMABLE_UPLOAD_INIT_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

function buildYouTubeInitiateErrorPayload(status: number, rawErrorText: string) {
  let rawMessage = `YouTube upload initialization failed (${status}).`;
  let reason = "";

  try {
    const parsed = JSON.parse(rawErrorText);
    if (parsed?.error?.message) {
      rawMessage = String(parsed.error.message).slice(0, 240);
    }
    const firstReason = parsed?.error?.errors?.[0]?.reason;
    if (typeof firstReason === "string") {
      reason = firstReason;
    }
  } catch {
    // Preserve safe generic status message
  }

  const lowerReason = reason.toLowerCase();
  const lowerMsg = rawMessage.toLowerCase();
  const isTransient = status >= 500 || status === 429 || status === 408;

  let formattedError = reason ? `YouTube error (${reason}): ${rawMessage}` : rawMessage;
  let errorCode = reason ? `YT_${reason.toUpperCase()}` : `YT_HTTP_${status}`;

  if (lowerReason === "invalidtags" || lowerMsg.includes("invalid video keywords")) {
    errorCode = "YT_INVALID_TAGS";
    formattedError =
      "YouTube rejected the video tags/keywords (combined quoted tags exceeded YouTube's 500-character limit or contained unsupported characters like < or >). Edit your tags and retry.";
  } else if (
    lowerReason === "quotaexceeded" ||
    lowerReason === "dailylimitexceeded" ||
    lowerMsg.includes("quota")
  ) {
    errorCode = "YT_QUOTA_EXCEEDED";
    formattedError = "YouTube API daily quota limit reached. Please try again later.";
  } else if (lowerReason === "uploadlimitexceeded") {
    errorCode = "YT_UPLOAD_LIMIT";
    formattedError =
      "This YouTube channel reached its daily upload limit. Wait 24 hours or verify channel features in YouTube Studio.";
  } else if (status === 401 || status === 403 || lowerReason === "forbidden") {
    errorCode = "YT_AUTH_OR_PERMISSION";
    formattedError = `YouTube permission or authorization error (${status}): ${rawMessage}. Try reconnecting this YouTube channel in Channels.`;
  }

  return {
    error: formattedError,
    errorCode,
    errorStage: "yt_initiate",
    isTransient,
    errorDetails: sanitizeErrorDetails({
      stage: "yt_initiate",
      reason: reason || null,
      http_status: status,
      is_transient: isTransient,
      raw_message: rawMessage,
    }),
  };
}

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
      tags: sanitizeYouTubeTags(Array.isArray(tags) ? tags : [], 490, 50),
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
      const errPayload = buildYouTubeInitiateErrorPayload(initResponse.status, errorText);
      return NextResponse.json(errPayload, {
        status: initResponse.status >= 400 && initResponse.status < 600 ? initResponse.status : 502,
      });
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
