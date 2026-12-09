import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { parseBody, youtubePlaylistAddSchema } from "@/lib/validation/schemas";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const YOUTUBE_PLAYLIST_ITEMS_URL =
  "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const rl = await checkRateLimit(
      RATE_LIMITS.UPLOAD_PROXY,
      `user:${user.id}:yt_playlist_add`
    );
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const parsed = parseBody(youtubePlaylistAddSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, playlistId, videoId } = parsed.data;

    let accessToken: string;
    try {
      accessToken = await getValidAccessToken(socialAccountId, user.id);
    } catch (err: any) {
      const msg = err?.message || "YouTube channel access failed.";
      const isNotFound = msg.includes("not found or access denied");
      return NextResponse.json(
        { error: msg },
        { status: isNotFound ? 404 : 400 }
      );
    }

    const ytRes = await fetch(YOUTUBE_PLAYLIST_ITEMS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        snippet: {
          playlistId,
          resourceId: {
            kind: "youtube#video",
            videoId,
          },
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!ytRes.ok) {
      const errorText = await ytRes.text();
      const lower = errorText.toLowerCase();
      const needsReconnect =
        ytRes.status === 401 ||
        (ytRes.status === 403 &&
          (lower.includes("insufficientpermissions") ||
            lower.includes("insufficient authentication scopes") ||
            lower.includes("access_token_scope_insufficient")));

      let googleMessage = `YouTube playlist error (${ytRes.status})`;
      try {
        const errJson = JSON.parse(errorText);
        if (errJson?.error?.message) {
          googleMessage = String(errJson.error.message).slice(0, 200);
        }
      } catch {
        // fallback message
      }

      return NextResponse.json(
        { error: googleMessage, needsReconnect },
        { status: ytRes.status >= 400 && ytRes.status < 600 ? ytRes.status : 502 }
      );
    }

    const data = await ytRes.json();

    return NextResponse.json({
      success: true,
      playlistItemId: typeof data?.id === "string" ? data.id : null,
      playlistId,
      videoId,
    });
  } catch (error: any) {
    console.error("Error in POST /api/youtube/playlists/add-video:", error);
    return NextResponse.json(
      { error: "Failed to add video to YouTube playlist." },
      { status: 500 }
    );
  }
}
