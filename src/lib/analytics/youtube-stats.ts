import { getValidAccessToken } from "@/lib/youtube/token-manager";

export interface YouTubeVideoStats {
  videoId: string;
  views: number;
  likes: number;
  comments: number;
}

/**
 * Fetches real-time statistics from YouTube Data API v3 for an array of video IDs.
 */
export async function fetchYouTubeVideoStats(
  items: { videoId: string; socialAccountId: string }[],
  userId?: string
): Promise<Record<string, YouTubeVideoStats>> {
  const result: Record<string, YouTubeVideoStats> = {};
  if (items.length === 0) return result;

  const byAccount: Record<string, string[]> = {};
  for (const item of items) {
    if (!byAccount[item.socialAccountId]) {
      byAccount[item.socialAccountId] = [];
    }
    byAccount[item.socialAccountId].push(item.videoId);
  }

  for (const [socialAccountId, videoIds] of Object.entries(byAccount)) {
    try {
      const accessToken = await getValidAccessToken(socialAccountId, userId);

      const chunks: string[][] = [];
      for (let i = 0; i < videoIds.length; i += 50) {
        chunks.push(videoIds.slice(i, i + 50));
      }

      for (const chunk of chunks) {
        const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${chunk
          .map((id) => encodeURIComponent(id))
          .join(",")}`;
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(8_000),
        });

        if (!response.ok) {
          console.warn(
            `YouTube stats API returned HTTP ${response.status} for account ${socialAccountId}`
          );
          continue;
        }

        const data = await response.json();
        for (const item of data.items || []) {
          const stats = item.statistics || {};
          result[item.id] = {
            videoId: item.id,
            views: parseInt(stats.viewCount || "0", 10),
            likes: parseInt(stats.likeCount || "0", 10),
            comments: parseInt(stats.commentCount || "0", 10),
          };
        }
      }
    } catch (err) {
      console.warn(`Failed fetching YouTube statistics for account ${socialAccountId}:`, err);
    }
  }

  return result;
}
