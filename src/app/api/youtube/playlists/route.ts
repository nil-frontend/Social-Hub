import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { uuidSchema } from "@/lib/validation/schemas";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const YOUTUBE_PLAYLISTS_URL =
  "https://www.googleapis.com/youtube/v3/playlists";
const MAX_PLAYLIST_PAGES = 4; // Up to 200 playlists per fetch

export interface YouTubePlaylistSummary {
  id: string;
  title: string;
  privacyStatus: string;
  itemCount: number;
}

function isInsufficientScopeOrAuth(status: number, bodyText: string): {
  insufficientScope: boolean;
  unauthorized: boolean;
} {
  const lower = bodyText.toLowerCase();
  const insufficientScope =
    status === 403 &&
    (lower.includes("insufficientpermissions") ||
      lower.includes("insufficient authentication scopes") ||
      lower.includes("access_token_scope_insufficient"));
  const unauthorized = status === 401;
  return { insufficientScope, unauthorized };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const rl = await checkRateLimit(
      RATE_LIMITS.YOUTUBE_PLAYLISTS_READ,
      `user:${user.id}:yt_playlists`
    );
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawAccountId = (
      request.nextUrl.searchParams.get("socialAccountId") || ""
    ).trim();
    const parsedAccount = uuidSchema.safeParse(rawAccountId);
    if (!parsedAccount.success) {
      return NextResponse.json(
        { error: "Invalid socialAccountId." },
        { status: 400 }
      );
    }

    let accessToken: string;
    try {
      accessToken = await getValidAccessToken(parsedAccount.data, user.id);
    } catch (err: any) {
      const msg = err?.message || "YouTube channel access failed.";
      const isNotFound = msg.includes("not found or access denied");
      return NextResponse.json(
        { error: msg, playlists: [] },
        { status: isNotFound ? 404 : 400 }
      );
    }

    const playlists: YouTubePlaylistSummary[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < MAX_PLAYLIST_PAGES; page++) {
      const url = new URL(YOUTUBE_PLAYLISTS_URL);
      url.searchParams.set("part", "snippet,contentDetails,status");
      url.searchParams.set("mine", "true");
      url.searchParams.set("maxResults", "50");
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }

      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        const errorText = await res.text();
        const { insufficientScope, unauthorized } = isInsufficientScopeOrAuth(
          res.status,
          errorText
        );

        if (insufficientScope || unauthorized) {
          return NextResponse.json(
            {
              error:
                "Playlist access requires reconnecting this YouTube channel in Channels.",
              needsReconnect: true,
              playlists: [],
            },
            { status: res.status }
          );
        }

        let googleMessage = `YouTube API error (${res.status})`;
        try {
          const parsed = JSON.parse(errorText);
          if (parsed?.error?.message) {
            googleMessage = String(parsed.error.message).slice(0, 200);
          }
        } catch {
          // keep generic message
        }

        return NextResponse.json(
          { error: googleMessage, playlists: [] },
          { status: res.status >= 400 && res.status < 600 ? res.status : 502 }
        );
      }

      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const item of items) {
        if (!item?.id || typeof item.id !== "string") continue;
        playlists.push({
          id: item.id,
          title:
            typeof item?.snippet?.title === "string" && item.snippet.title.trim()
              ? item.snippet.title.trim()
              : "Untitled Playlist",
          privacyStatus:
            typeof item?.status?.privacyStatus === "string"
              ? item.status.privacyStatus
              : "private",
          itemCount:
            typeof item?.contentDetails?.itemCount === "number"
              ? item.contentDetails.itemCount
              : 0,
        });
      }

      if (typeof data?.nextPageToken === "string" && data.nextPageToken) {
        pageToken = data.nextPageToken;
      } else {
        break;
      }
    }

    return NextResponse.json(
      { playlists },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("Error in GET /api/youtube/playlists:", error);
    return NextResponse.json(
      { error: "Failed to fetch YouTube playlists.", playlists: [] },
      { status: 500 }
    );
  }
}
