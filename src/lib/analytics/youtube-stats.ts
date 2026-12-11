import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";

export interface YouTubeVideoStats {
  videoId: string;
  views: number;
  likes: number;
  comments: number;
  thumbnailUrl: string | null;
  privacyStatus?: string;
}

export interface YouTubeStatsBatchResult {
  stats: Record<string, YouTubeVideoStats>;
  warnings: string[];
}

function toSafeCount(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

/**
 * Fetches real-time statistics, thumbnails, and status from YouTube Data API v3
 * for an array of uploaded/published video IDs grouped by channel.
 */
export async function fetchYouTubeVideoStats(
  items: { videoId: string; socialAccountId: string }[],
  userId?: string
): Promise<YouTubeStatsBatchResult> {
  const stats: Record<string, YouTubeVideoStats> = {};
  const warnings: string[] = [];
  if (items.length === 0) return { stats, warnings };

  const byAccount = new Map<string, Set<string>>();
  for (const item of items) {
    const cleanId = item.videoId.trim();
    if (!cleanId) continue;
    let set = byAccount.get(item.socialAccountId);
    if (!set) {
      set = new Set<string>();
      byAccount.set(item.socialAccountId, set);
    }
    set.add(cleanId);
  }

  for (const [socialAccountId, videoIdSet] of byAccount.entries()) {
    const videoIds = Array.from(videoIdSet);
    if (videoIds.length === 0) continue;

    try {
      const accessToken = await getValidAccessToken(socialAccountId, userId);

      for (let i = 0; i < videoIds.length; i += 50) {
        const chunk = videoIds.slice(i, i + 50);
        const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,status&id=${chunk
          .map((id) => encodeURIComponent(id))
          .join(",")}`;

        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          const errJson = await response.json().catch(() => null);
          const apiMsg =
            typeof errJson?.error?.message === "string"
              ? errJson.error.message.slice(0, 140)
              : `HTTP ${response.status}`;
          console.warn(
            `YouTube stats API returned HTTP ${response.status} for account ${socialAccountId}: ${apiMsg}`
          );
          warnings.push(`YouTube stats request failed (${apiMsg}).`);
          continue;
        }

        const data = await response.json().catch(() => null);
        for (const item of data?.items || []) {
          if (!item?.id) continue;
          const videoStats = item.statistics || {};
          const thumbs = item.snippet?.thumbnails || {};
          const rawThumb =
            thumbs?.medium?.url || thumbs?.high?.url || thumbs?.default?.url || null;

          stats[item.id] = {
            videoId: item.id,
            views: toSafeCount(videoStats.viewCount),
            likes: toSafeCount(videoStats.likeCount),
            comments: toSafeCount(videoStats.commentCount),
            thumbnailUrl: sanitizeSafeHttpsUrl(rawThumb),
            privacyStatus:
              typeof item.status?.privacyStatus === "string"
                ? item.status.privacyStatus
                : undefined,
          };
        }
      }
    } catch (err: any) {
      const msg = err?.message ? String(err.message).slice(0, 160) : "Unknown error";
      console.warn(`Failed fetching YouTube statistics for account ${socialAccountId}:`, msg);
      warnings.push(
        /inactive|expired|revoked|reconnect/i.test(msg)
          ? msg
          : "Could not refresh live YouTube stats — verify channel connection in Channels."
      );
    }
  }

  return { stats, warnings };
}
