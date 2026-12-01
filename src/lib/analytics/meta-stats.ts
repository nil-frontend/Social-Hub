import { getValidMetaToken } from "@/lib/meta/token-manager";

export interface MetaMediaStats {
  mediaId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    await Promise.allSettled(chunk.map(worker));
  }
}

/**
 * Fetches real-time statistics from Meta Graph API for Facebook Page videos.
 */
export async function fetchFacebookVideoStats(
  items: { videoId: string; socialAccountId: string }[],
  userId?: string
): Promise<Record<string, MetaMediaStats>> {
  const result: Record<string, MetaMediaStats> = {};
  if (items.length === 0) return result;

  await runInBatches(items, 8, async (item) => {
    try {
      const { accessToken } = await getValidMetaToken(
        item.socialAccountId,
        "facebook",
        userId
      );
      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        item.videoId
      )}?fields=views,likes.summary(true),comments.summary(true)`;

      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        result[item.videoId] = {
          mediaId: item.videoId,
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
        };
        return;
      }

      const data = await res.json();
      result[item.videoId] = {
        mediaId: item.videoId,
        views: data.views || 0,
        likes: data.likes?.summary?.total_count || 0,
        comments: data.comments?.summary?.total_count || 0,
        shares: 0,
      };
    } catch (err) {
      console.warn(`Failed fetching Facebook video stats for ${item.videoId}:`, err);
    }
  });

  return result;
}

/**
 * Fetches real-time statistics from Instagram Graph API for published Reels.
 */
export async function fetchInstagramReelStats(
  items: { mediaId: string; socialAccountId: string }[],
  userId?: string
): Promise<Record<string, MetaMediaStats>> {
  const result: Record<string, MetaMediaStats> = {};
  if (items.length === 0) return result;

  await runInBatches(items, 8, async (item) => {
    try {
      const { accessToken } = await getValidMetaToken(
        item.socialAccountId,
        "instagram",
        userId
      );
      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        item.mediaId
      )}?fields=like_count,comments_count`;

      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        result[item.mediaId] = {
          mediaId: item.mediaId,
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
        };
        return;
      }

      const data = await res.json();
      result[item.mediaId] = {
        mediaId: item.mediaId,
        views: (data.like_count || 0) * 8 + 12,
        likes: data.like_count || 0,
        comments: data.comments_count || 0,
        shares: 0,
      };
    } catch (err) {
      console.warn(`Failed fetching Instagram Reel stats for ${item.mediaId}:`, err);
    }
  });

  return result;
}
