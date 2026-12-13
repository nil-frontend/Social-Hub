import {
  deactivateMetaAccountIfRevoked,
  getValidMetaToken,
  type ValidMetaTokenResult,
} from "@/lib/meta/token-manager";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type { SocialAccount } from "@/types/database";

export interface MetaMediaStats {
  mediaId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  thumbnailUrl: string | null;
  permalink: string | null;
  viewsAvailable: boolean;
}

export interface MetaStatsBatchResult {
  stats: Record<string, MetaMediaStats>;
  warnings: string[];
  missingInsightsPermission: boolean;
}

const META_GRAPH_VERSION = "v21.0";

function toSafeCount(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

function isMetaPermissionError(payload: any, httpStatus: number): boolean {
  const code = payload?.error?.code;
  const subcode = payload?.error?.error_subcode;
  const msg = String(payload?.error?.message || "");
  if (httpStatus === 403 || code === 10 || code === 200 || code === 299) {
    return true;
  }
  if (subcode === 33 || /permission|authorized|capability/i.test(msg)) {
    return true;
  }
  return false;
}

function parseInsightsMetricValue(entry: any): number {
  if (!entry) return 0;
  if (Array.isArray(entry.values) && entry.values.length > 0) {
    return toSafeCount(entry.values[0]?.value);
  }
  if (entry.total_value && entry.total_value.value !== undefined) {
    return toSafeCount(entry.total_value.value);
  }
  return 0;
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

function createMetaTokenCache(userId?: string) {
  const cache = new Map<string, Promise<ValidMetaTokenResult>>();

  return (
    socialAccountId: string,
    platform: Extract<SocialAccount["platform"], "facebook" | "instagram">
  ): Promise<ValidMetaTokenResult> => {
    const key = `${platform}:${socialAccountId}`;
    let pending = cache.get(key);
    if (!pending) {
      pending = getValidMetaToken(socialAccountId, platform, userId);
      cache.set(key, pending);
    }
    return pending;
  };
}

/**
 * Fetches real-time engagement and video_insights views from Meta Graph API
 * for published Facebook Page videos & Reels.
 */
export async function fetchFacebookVideoStats(
  items: { videoId: string; socialAccountId: string }[],
  userId?: string
): Promise<MetaStatsBatchResult> {
  const stats: Record<string, MetaMediaStats> = Object.create(null);
  const warningsSet = new Set<string>();
  let missingInsightsPermission = false;

  if (items.length === 0) {
    return { stats, warnings: [], missingInsightsPermission };
  }

  // Deduplicate by videoId so repeated references hit Graph API once
  const uniqueItems: { videoId: string; socialAccountId: string }[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    const cleanId = item.videoId.trim();
    if (!cleanId || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    uniqueItems.push({ videoId: cleanId, socialAccountId: item.socialAccountId });
  }

  const getTokenCached = createMetaTokenCache(userId);

  await runInBatches(uniqueItems, 6, async (item) => {
    try {
      const { accessToken } = await getTokenCached(item.socialAccountId, "facebook");
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      };

      // 1. Fetch safe engagement & thumbnail fields (never bundle deprecated `views` here)
      const baseUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        item.videoId
      )}?fields=${encodeURIComponent("likes.summary(true),comments.summary(true),picture,permalink_url")}`;

      const insightsUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        item.videoId
      )}/video_insights?metric=${encodeURIComponent("total_video_views")}`;

      const [baseRes, insightsRes] = await Promise.all([
        fetch(baseUrl, { headers, signal: AbortSignal.timeout(8_000) }),
        fetch(insightsUrl, { headers, signal: AbortSignal.timeout(8_000) }),
      ]);

      const baseData = await baseRes.json().catch(() => null);
      if (!baseRes.ok) {
        await deactivateMetaAccountIfRevoked(item.socialAccountId, baseData);
        if (baseData?.error?.code === 190) {
          warningsSet.add("Facebook session expired or revoked — reconnect in Channels.");
        }
      }

      const likes = baseRes.ok ? toSafeCount(baseData?.likes?.summary?.total_count) : 0;
      const comments = baseRes.ok ? toSafeCount(baseData?.comments?.summary?.total_count) : 0;
      const thumbnailUrl = baseRes.ok ? sanitizeSafeHttpsUrl(baseData?.picture) : null;
      const rawPermalink =
        typeof baseData?.permalink_url === "string"
          ? baseData.permalink_url.startsWith("/")
            ? `https://www.facebook.com${baseData.permalink_url}`
            : baseData.permalink_url
          : null;
      const permalink = sanitizeSafeHttpsUrl(rawPermalink);

      let views = 0;
      let viewsAvailable = false;

      const insightsData = await insightsRes.json().catch(() => null);
      if (insightsRes.ok && Array.isArray(insightsData?.data)) {
        const viewMetric = insightsData.data.find(
          (m: any) => m?.name === "total_video_views" || m?.name === "views"
        );
        if (viewMetric) {
          views = parseInsightsMetricValue(viewMetric);
          viewsAvailable = true;
        }
      } else if (!insightsRes.ok && isMetaPermissionError(insightsData, insightsRes.status)) {
        missingInsightsPermission = true;
      }

      // Fallback to direct `views` node field when video_insights didn't yield a metric
      if (!viewsAvailable) {
        const viewsRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            item.videoId
          )}?fields=views`,
          { headers, signal: AbortSignal.timeout(6_000) }
        ).catch(() => null);

        if (viewsRes?.ok) {
          const viewsJson = await viewsRes.json().catch(() => null);
          if (viewsJson && viewsJson.views !== undefined) {
            views = toSafeCount(viewsJson.views);
            viewsAvailable = true;
          }
        }
      }

      stats[item.videoId] = {
        mediaId: item.videoId,
        views,
        likes,
        comments,
        shares: 0,
        thumbnailUrl,
        permalink,
        viewsAvailable,
      };
    } catch (err: any) {
      const msg = err?.message ? String(err.message).slice(0, 140) : "Unknown error";
      console.warn(`Failed fetching Facebook video stats for ${item.videoId}:`, msg);
      if (/inactive|paused|missing encrypted|reconnect/i.test(msg)) {
        warningsSet.add(msg);
      }
    }
  });

  return {
    stats,
    warnings: Array.from(warningsSet),
    missingInsightsPermission,
  };
}

/**
 * Fetches real-time statistics and Insights from Instagram Graph API for published Reels.
 * Queries `graph.facebook.com/v21.0` first, falling back to `graph.instagram.com/v21.0`
 * for direct Instagram Login tokens.
 */
export async function fetchInstagramReelStats(
  items: { mediaId: string; socialAccountId: string }[],
  userId?: string
): Promise<MetaStatsBatchResult> {
  const stats: Record<string, MetaMediaStats> = Object.create(null);
  const warningsSet = new Set<string>();
  let missingInsightsPermission = false;

  if (items.length === 0) {
    return { stats, warnings: [], missingInsightsPermission };
  }

  const uniqueItems: { mediaId: string; socialAccountId: string }[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    const cleanId = item.mediaId.trim();
    if (!cleanId || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    uniqueItems.push({ mediaId: cleanId, socialAccountId: item.socialAccountId });
  }

  const getTokenCached = createMetaTokenCache(userId);

  await runInBatches(uniqueItems, 6, async (item) => {
    try {
      const { accessToken } = await getTokenCached(item.socialAccountId, "instagram");
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      };

      const encodedId = encodeURIComponent(item.mediaId);
      const basicFields = encodeURIComponent("like_count,comments_count,thumbnail_url,permalink");

      let activeHost = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
      let basicRes = await fetch(`${activeHost}/${encodedId}?fields=${basicFields}`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      let basicData = await basicRes.json().catch(() => null);

      // Fallback for tokens issued via direct Instagram Login (graph.instagram.com)
      if (!basicRes.ok && basicData?.error?.code !== 190) {
        const igHost = `https://graph.instagram.com/${META_GRAPH_VERSION}`;
        const directRes = await fetch(`${igHost}/${encodedId}?fields=${basicFields}`, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);

        if (directRes) {
          const directData = await directRes.json().catch(() => null);
          if (directRes.ok) {
            activeHost = igHost;
            basicRes = directRes;
            basicData = directData;
          }
        }
      }

      if (!basicRes.ok) {
        await deactivateMetaAccountIfRevoked(item.socialAccountId, basicData);
        if (basicData?.error?.code === 190) {
          warningsSet.add("Instagram session expired or revoked — reconnect in Channels.");
        }
        stats[item.mediaId] = {
          mediaId: item.mediaId,
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          thumbnailUrl: null,
          permalink: null,
          viewsAvailable: false,
        };
        return;
      }

      const likes = toSafeCount(basicData?.like_count);
      const comments = toSafeCount(basicData?.comments_count);
      const thumbnailUrl = sanitizeSafeHttpsUrl(basicData?.thumbnail_url);
      const permalink = sanitizeSafeHttpsUrl(basicData?.permalink);

      // Query real Insights API for views & shares (never fabricate views from likes)
      let views = 0;
      let shares = 0;
      let viewsAvailable = false;

      const metricCandidates = ["views,shares", "views", "plays,shares", "plays"];
      for (const metricList of metricCandidates) {
        const insightsUrl = `${activeHost}/${encodedId}/insights?metric=${encodeURIComponent(
          metricList
        )}`;
        const insRes = await fetch(insightsUrl, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);

        if (!insRes) continue;
        const insData = await insRes.json().catch(() => null);

        if (insRes.ok && Array.isArray(insData?.data)) {
          for (const entry of insData.data) {
            if (entry?.name === "views" || entry?.name === "plays") {
              views = parseInsightsMetricValue(entry);
              viewsAvailable = true;
            } else if (entry?.name === "shares") {
              shares = parseInsightsMetricValue(entry);
            }
          }
          // Stop probing once Insights endpoint succeeds (even if data: [] due to <48h/threshold)
          break;
        }

        if (isMetaPermissionError(insData, insRes.status)) {
          missingInsightsPermission = true;
          break;
        }
      }

      stats[item.mediaId] = {
        mediaId: item.mediaId,
        views,
        likes,
        comments,
        shares,
        thumbnailUrl,
        permalink,
        viewsAvailable,
      };
    } catch (err: any) {
      const msg = err?.message ? String(err.message).slice(0, 140) : "Unknown error";
      console.warn(`Failed fetching Instagram Reel stats for ${item.mediaId}:`, msg);
      if (/inactive|paused|missing encrypted|reconnect/i.test(msg)) {
        warningsSet.add(msg);
      }
    }
  });

  return {
    stats,
    warnings: Array.from(warningsSet),
    missingInsightsPermission,
  };
}
