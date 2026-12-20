import {
  deactivateMetaAccountIfRevoked,
  getValidMetaToken,
  type ValidMetaTokenResult,
} from "@/lib/meta/token-manager";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type { ChannelInsightsItem } from "@/types/analytics";
import type { SocialAccount } from "@/types/database";

export interface MetaMediaStats {
  mediaId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  reach: number | null;
  saved: number | null;
  totalInteractions: number | null;
  avgWatchTimeSeconds: number | null;
  watchTimeMinutes: number | null;
  durationSeconds: number | null;
  retentionPercent: number | null;
  thumbnailUrl: string | null;
  permalink: string | null;
  viewsAvailable: boolean;
}

export interface MetaStatsBatchResult {
  stats: Record<string, MetaMediaStats>;
  warnings: string[];
  missingInsightsPermission: boolean;
}

export interface MetaRecentMediaItem {
  mediaId: string;
  title: string;
  publishedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  reach: number | null;
  saved: number | null;
  totalInteractions: number | null;
  avgWatchTimeSeconds: number | null;
  durationSeconds: number | null;
  retentionPercent: number | null;
  thumbnailUrl: string | null;
  permalink: string | null;
}

const META_GRAPH_VERSION = "v21.0";

function toSafeCount(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

function toSafeNumber(raw: unknown): number | null {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function isMetaPermissionError(payload: Record<string, unknown> | null, httpStatus: number): boolean {
  const errObj = (payload?.error as Record<string, unknown> | undefined) || undefined;
  const code = Number(errObj?.code || 0);
  const subcode = Number(errObj?.error_subcode || 0);
  const msg = String(errObj?.message || "");
  if (httpStatus === 403 || code === 10 || code === 200 || code === 299) {
    return true;
  }
  if (subcode === 33 || /permission|authorized|capability/i.test(msg)) {
    return true;
  }
  return false;
}

function parseInsightsMetricValue(entry: Record<string, unknown> | undefined): number | null {
  if (!entry) return null;
  if (Array.isArray(entry.values) && entry.values.length > 0) {
    const val = (entry.values[0] as Record<string, unknown> | undefined)?.value;
    return toSafeNumber(val);
  }
  const tv = entry.total_value as Record<string, unknown> | undefined;
  if (tv && tv.value !== undefined) {
    return toSafeNumber(tv.value);
  }
  return null;
}

function sumDailyInsightsSeries(entry: Record<string, unknown> | undefined): number | null {
  if (!entry) return null;
  if (Array.isArray(entry.values) && entry.values.length > 0) {
    let total = 0;
    let foundAny = false;
    for (const pt of entry.values as Array<Record<string, unknown>>) {
      const n = toSafeNumber(pt?.value);
      if (n !== null) {
        total += n;
        foundAny = true;
      }
    }
    return foundAny ? Math.round(total) : null;
  }
  const tv = entry.total_value as Record<string, unknown> | undefined;
  if (tv && tv.value !== undefined) {
    const n = toSafeNumber(tv.value);
    return n !== null ? Math.round(n) : null;
  }
  return null;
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
 * Fetches real-time engagement and non-deprecated `video_insights` from Meta Graph API
 * for published Facebook Page videos & Reels.
 * NOTE: Legacy `total_video_views_unique` is deprecated by Meta and is NOT requested.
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

      const baseUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        item.videoId
      )}?fields=${encodeURIComponent("likes.summary(true),comments.summary(true),picture,permalink_url,length")}`;

      const baseRes = await fetch(baseUrl, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      const baseData = (await baseRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!baseRes.ok) {
        await deactivateMetaAccountIfRevoked(item.socialAccountId, baseData);
        const errCode = Number((baseData?.error as Record<string, unknown> | undefined)?.code || 0);
        if (errCode === 190) {
          warningsSet.add("Facebook session expired or revoked — reconnect in Channels.");
        }
      }

      const likesObj = baseData?.likes as { summary?: { total_count?: unknown } } | undefined;
      const commentsObj = baseData?.comments as { summary?: { total_count?: unknown } } | undefined;
      const likes = baseRes.ok ? toSafeCount(likesObj?.summary?.total_count) : 0;
      const comments = baseRes.ok ? toSafeCount(commentsObj?.summary?.total_count) : 0;
      const durationSeconds = baseRes.ok ? toSafeNumber(baseData?.length) : null;
      const thumbnailUrl = baseRes.ok ? sanitizeSafeHttpsUrl(baseData?.picture as string | null) : null;
      const rawPermalink =
        typeof baseData?.permalink_url === "string"
          ? baseData.permalink_url.startsWith("/")
            ? `https://www.facebook.com${baseData.permalink_url}`
            : baseData.permalink_url
          : null;
      const permalink = sanitizeSafeHttpsUrl(rawPermalink);

      let views = 0;
      let viewsAvailable = false;
      let avgWatchTimeSeconds: number | null = null;
      let watchTimeMinutes: number | null = null;

      // Probe non-deprecated video_insights first; fall back to total_video_views if a metric rejects
      const fbMetricCandidates = [
        "total_video_views,total_video_avg_time_watched,total_video_view_total_time",
        "total_video_views",
      ];

      for (const metricList of fbMetricCandidates) {
        const insightsUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
          item.videoId
        )}/video_insights?metric=${encodeURIComponent(metricList)}`;
        const insightsRes = await fetch(insightsUrl, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);
        if (!insightsRes) continue;
        const insightsData = (await insightsRes.json().catch(() => null)) as Record<
          string,
          unknown
        > | null;

        if (insightsRes.ok && Array.isArray(insightsData?.data)) {
          for (const entry of insightsData.data as Array<Record<string, unknown>>) {
            const val = parseInsightsMetricValue(entry);
            if (val === null) continue;
            if (entry?.name === "total_video_views" || entry?.name === "views") {
              views = Math.trunc(val);
              viewsAvailable = true;
            } else if (entry?.name === "total_video_avg_time_watched") {
              // Meta returns ms -> seconds
              avgWatchTimeSeconds = Math.round((val / 1000) * 10) / 10;
            } else if (entry?.name === "total_video_view_total_time") {
              // Meta returns ms -> minutes
              watchTimeMinutes = Math.round((val / 60_000) * 10) / 10;
            }
          }
          break;
        }

        if (isMetaPermissionError(insightsData, insightsRes.status)) {
          missingInsightsPermission = true;
          break;
        }
      }

      // Fallback to direct `views` node field when video_insights didn't yield views
      if (!viewsAvailable) {
        const viewsRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            item.videoId
          )}?fields=views`,
          { headers, signal: AbortSignal.timeout(6_000) }
        ).catch(() => null);

        if (viewsRes?.ok) {
          const viewsJson = (await viewsRes.json().catch(() => null)) as Record<
            string,
            unknown
          > | null;
          if (viewsJson && viewsJson.views !== undefined) {
            views = toSafeCount(viewsJson.views);
            viewsAvailable = true;
          }
        }
      }

      const retentionPercent =
        avgWatchTimeSeconds !== null && durationSeconds !== null && durationSeconds > 0
          ? Math.min(500, Math.round((avgWatchTimeSeconds / durationSeconds) * 1000) / 10)
          : null;

      stats[item.videoId] = {
        mediaId: item.videoId,
        views,
        likes,
        comments,
        shares: 0,
        reach: null,
        saved: null,
        totalInteractions: null,
        avgWatchTimeSeconds,
        watchTimeMinutes,
        durationSeconds,
        retentionPercent,
        thumbnailUrl,
        permalink,
        viewsAvailable,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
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
 * for direct Instagram Login tokens. Time metrics from Meta (ms) are converted to seconds/minutes.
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
      let basicData = (await basicRes.json().catch(() => null)) as Record<string, unknown> | null;

      // Fallback for tokens issued via direct Instagram Login (graph.instagram.com)
      const basicErrCode = Number((basicData?.error as Record<string, unknown> | undefined)?.code || 0);
      if (!basicRes.ok && basicErrCode !== 190) {
        const igHost = `https://graph.instagram.com/${META_GRAPH_VERSION}`;
        const directRes = await fetch(`${igHost}/${encodedId}?fields=${basicFields}`, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);

        if (directRes) {
          const directData = (await directRes.json().catch(() => null)) as Record<
            string,
            unknown
          > | null;
          if (directRes.ok) {
            activeHost = igHost;
            basicRes = directRes;
            basicData = directData;
          }
        }
      }

      if (!basicRes.ok) {
        await deactivateMetaAccountIfRevoked(item.socialAccountId, basicData);
        const errCode = Number((basicData?.error as Record<string, unknown> | undefined)?.code || 0);
        if (errCode === 190) {
          warningsSet.add("Instagram session expired or revoked — reconnect in Channels.");
        }
        stats[item.mediaId] = {
          mediaId: item.mediaId,
          views: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          reach: null,
          saved: null,
          totalInteractions: null,
          avgWatchTimeSeconds: null,
          watchTimeMinutes: null,
          durationSeconds: null,
          retentionPercent: null,
          thumbnailUrl: null,
          permalink: null,
          viewsAvailable: false,
        };
        return;
      }

      const likes = toSafeCount(basicData?.like_count);
      const comments = toSafeCount(basicData?.comments_count);
      const thumbnailUrl = sanitizeSafeHttpsUrl(basicData?.thumbnail_url as string | null);
      const permalink = sanitizeSafeHttpsUrl(basicData?.permalink as string | null);

      let views = 0;
      let shares = 0;
      let reach: number | null = null;
      let saved: number | null = null;
      let totalInteractions: number | null = null;
      let avgWatchTimeSeconds: number | null = null;
      let watchTimeMinutes: number | null = null;
      let viewsAvailable = false;

      // Full Reels metrics first; step down gracefully if a media node rejects one metric
      const metricCandidates = [
        "views,reach,saved,shares,total_interactions,ig_reels_avg_watch_time,ig_reels_video_view_total_time",
        "views,reach,saved,shares,total_interactions",
        "views,shares",
        "views",
      ];

      for (const metricList of metricCandidates) {
        const insightsUrl = `${activeHost}/${encodedId}/insights?metric=${encodeURIComponent(
          metricList
        )}`;
        const insRes = await fetch(insightsUrl, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);

        if (!insRes) continue;
        const insData = (await insRes.json().catch(() => null)) as Record<string, unknown> | null;

        if (insRes.ok && Array.isArray(insData?.data)) {
          for (const entry of insData.data as Array<Record<string, unknown>>) {
            const val = parseInsightsMetricValue(entry);
            if (val === null) continue;
            switch (entry?.name) {
              case "views":
              case "plays":
                views = Math.trunc(val);
                viewsAvailable = true;
                break;
              case "reach":
                reach = Math.trunc(val);
                break;
              case "saved":
                saved = Math.trunc(val);
                break;
              case "shares":
                shares = Math.trunc(val);
                break;
              case "total_interactions":
                totalInteractions = Math.trunc(val);
                break;
              case "ig_reels_avg_watch_time":
                // Meta returns ms -> seconds
                avgWatchTimeSeconds = Math.round((val / 1000) * 10) / 10;
                break;
              case "ig_reels_video_view_total_time":
                // Meta returns ms -> minutes
                watchTimeMinutes = Math.round((val / 60_000) * 10) / 10;
                break;
            }
          }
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
        reach,
        saved,
        totalInteractions,
        avgWatchTimeSeconds,
        watchTimeMinutes,
        durationSeconds: null,
        retentionPercent: null,
        thumbnailUrl,
        permalink,
        viewsAvailable,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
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

/**
 * Fetches real Instagram Professional account-level insights (`followers_count`,
 * `follows_count`, `media_count`, plus period `views`, `reach`, `accounts_engaged`,
 * `total_interactions`).
 */
export async function fetchInstagramAccountInsights(
  accounts: Array<{
    id: string;
    platform_account_id: string;
    account_name: string;
    account_avatar_url: string | null;
  }>,
  periodDays: number,
  userId?: string
): Promise<{ insights: ChannelInsightsItem[]; warnings: string[] }> {
  const insights: ChannelInsightsItem[] = [];
  const warnings: string[] = [];
  if (accounts.length === 0) return { insights, warnings };

  // Meta IG rolling account insights cap at 30 days per query
  const safeDays = Math.min(30, Math.max(1, Math.floor(periodDays)));
  const untilSec = Math.floor(Date.now() / 1000);
  const sinceSec = untilSec - safeDays * 24 * 3600;

  await runInBatches(accounts, 4, async (acc) => {
    const limitations: string[] = [];
    if (periodDays > 30) {
      limitations.push("Instagram account Insights API caps rolling range at 30 days.");
    }

    let followers: number | null = null;
    let follows: number | null = null;
    let videoCount: number | null = null;
    let handleOrUrl: string | null = null;
    let periodViews: number | null = null;
    let periodReach: number | null = null;
    let periodAccountsEngaged: number | null = null;
    let periodInteractions: number | null = null;
    let gotInsights = false;

    try {
      const { accessToken } = await getValidMetaToken(acc.id, "instagram", userId);
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      };
      const encId = encodeURIComponent(acc.platform_account_id);
      const profileFields = encodeURIComponent("name,username,followers_count,follows_count,media_count");

      let activeHost = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
      let profRes = await fetch(`${activeHost}/${encId}?fields=${profileFields}`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      let profJson = (await profRes.json().catch(() => null)) as Record<string, unknown> | null;

      const profErrCode = Number((profJson?.error as Record<string, unknown> | undefined)?.code || 0);
      if (!profRes.ok && profErrCode !== 190) {
        const igHost = `https://graph.instagram.com/${META_GRAPH_VERSION}`;
        const directRes = await fetch(`${igHost}/${encId}?fields=${profileFields}`, {
          headers,
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);
        if (directRes?.ok) {
          activeHost = igHost;
          profRes = directRes;
          profJson = (await directRes.json().catch(() => null)) as Record<string, unknown> | null;
        }
      }

      if (profRes.ok && profJson) {
        followers = profJson.followers_count !== undefined ? toSafeCount(profJson.followers_count) : null;
        follows = profJson.follows_count !== undefined ? toSafeCount(profJson.follows_count) : null;
        videoCount = profJson.media_count !== undefined ? toSafeCount(profJson.media_count) : null;
        handleOrUrl = typeof profJson.username === "string" ? `@${profJson.username}` : null;
      } else {
        await deactivateMetaAccountIfRevoked(acc.id, profJson);
        limitations.push("Could not read Instagram profile counters.");
      }

      const insUrl = `${activeHost}/${encId}/insights?metric=${encodeURIComponent(
        "views,reach,accounts_engaged,total_interactions"
      )}&period=day&metric_type=total_value&since=${sinceSec}&until=${untilSec}`;

      const insRes = await fetch(insUrl, {
        headers,
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null);

      if (insRes) {
        const insJson = (await insRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (insRes.ok && Array.isArray(insJson?.data)) {
          gotInsights = true;
          for (const entry of insJson.data as Array<Record<string, unknown>>) {
            const val = parseInsightsMetricValue(entry);
            if (val === null) continue;
            if (entry?.name === "views") periodViews = Math.trunc(val);
            if (entry?.name === "reach") periodReach = Math.trunc(val);
            if (entry?.name === "accounts_engaged") periodAccountsEngaged = Math.trunc(val);
            if (entry?.name === "total_interactions") periodInteractions = Math.trunc(val);
          }
          if (insJson.data.length === 0) {
            limitations.push("Meta returned no account insights yet (up to 48h lag or <100 followers).");
          }
        } else if (isMetaPermissionError(insJson, insRes.status)) {
          limitations.push(
            "Account-level Instagram Insights require `instagram_manage_insights` (or `instagram_business_manage_insights`) permission."
          );
        } else {
          limitations.push(`Instagram account insights unavailable (HTTP ${insRes.status}).`);
        }
      }

      limitations.push(
        "Instagram Reels API does not expose a second-by-second retention curve; avg watch time is provided per Reel."
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
      limitations.push(msg);
      warnings.push(`Instagram (${acc.account_name}): ${msg}`);
    }

    insights.push({
      socialAccountId: acc.id,
      platform: "instagram",
      channelName: acc.account_name,
      channelAvatarUrl: sanitizeSafeHttpsUrl(acc.account_avatar_url),
      handleOrUrl,
      followers,
      follows,
      videoCount,
      lifetimeViews: null,
      periodDays: safeDays,
      periodViews,
      periodReach,
      periodAccountsEngaged,
      periodInteractions,
      periodWatchTimeMinutes: null,
      periodAvgViewDurationSeconds: null,
      periodAvgRetentionPercent: null,
      periodSubscribersGained: null,
      periodSubscribersLost: null,
      insightsStatus: gotInsights ? "full" : followers !== null ? "partial" : "limited",
      limitations,
    });
  });

  return { insights, warnings };
}

/**
 * Fetches real Facebook Page-level insights using non-deprecated v21+ metrics
 * (`page_media_view`, `page_post_engagements` daily sums + de-duplicated
 * `page_total_media_view_unique` with `week` or `days_28` period so repeat viewers
 * are never double-counted).
 */
export async function fetchFacebookPageInsights(
  accounts: Array<{
    id: string;
    platform_account_id: string;
    account_name: string;
    account_avatar_url: string | null;
  }>,
  periodDays: number,
  userId?: string
): Promise<{ insights: ChannelInsightsItem[]; warnings: string[] }> {
  const insights: ChannelInsightsItem[] = [];
  const warnings: string[] = [];
  if (accounts.length === 0) return { insights, warnings };

  // Meta Page Insights max window ~90 days per request
  const safeDays = Math.min(90, Math.max(1, Math.floor(periodDays)));
  const untilSec = Math.floor(Date.now() / 1000);
  const sinceSec = untilSec - safeDays * 24 * 3600;

  await runInBatches(accounts, 4, async (acc) => {
    const limitations: string[] = [];
    if (periodDays > 90) {
      limitations.push("Facebook Page Insights query capped to the last 90 days.");
    }

    let followers: number | null = null;
    let periodViews: number | null = null;
    let periodReach: number | null = null;
    let periodInteractions: number | null = null;
    let gotInsights = false;

    try {
      const { accessToken } = await getValidMetaToken(acc.id, "facebook", userId);
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      };
      const encId = encodeURIComponent(acc.platform_account_id);

      const pageRes = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/${encId}?fields=${encodeURIComponent(
          "name,followers_count,fan_count"
        )}`,
        { headers, signal: AbortSignal.timeout(8_000) }
      );
      const pageJson = (await pageRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (pageRes.ok) {
        if (pageJson?.followers_count !== undefined) {
          followers = toSafeCount(pageJson.followers_count);
        } else if (pageJson?.fan_count !== undefined) {
          followers = toSafeCount(pageJson.fan_count);
        }
      } else {
        await deactivateMetaAccountIfRevoked(acc.id, pageJson);
        limitations.push("Could not read Facebook Page follower count.");
      }

      const uniquePeriod = safeDays <= 7 ? "week" : "days_28";
      const insUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encId}/insights?metric=${encodeURIComponent(
        "page_media_view,page_post_engagements"
      )}&period=day&since=${sinceSec}&until=${untilSec}`;
      const reachUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encId}/insights?metric=${encodeURIComponent(
        "page_total_media_view_unique"
      )}&period=${uniquePeriod}&until=${untilSec}`;

      const [insRes, reachRes] = await Promise.all([
        fetch(insUrl, { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null),
        fetch(reachUrl, { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null),
      ]);

      if (insRes) {
        const insJson = (await insRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (insRes.ok && Array.isArray(insJson?.data)) {
          gotInsights = true;
          for (const entry of insJson.data as Array<Record<string, unknown>>) {
            const total = sumDailyInsightsSeries(entry);
            if (total === null) continue;
            if (entry?.name === "page_media_view") periodViews = total;
            if (entry?.name === "page_post_engagements") periodInteractions = total;
          }
          if (insJson.data.length === 0) {
            limitations.push("Meta returned empty Page insights for this window.");
          }
        } else if (isMetaPermissionError(insJson, insRes.status)) {
          limitations.push(
            "Deep Facebook Page insights (reach, media views, engagements) require the `read_insights` permission."
          );
        } else {
          limitations.push(`Facebook Page insights unavailable (HTTP ${insRes.status}).`);
        }
      }

      if (reachRes) {
        const reachJson = (await reachRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (reachRes.ok && Array.isArray(reachJson?.data) && reachJson.data.length > 0) {
          const entry = reachJson.data[0] as Record<string, unknown>;
          const vals = Array.isArray(entry.values)
            ? (entry.values as Array<Record<string, unknown>>)
            : [];
          const latest = vals.length > 0 ? toSafeNumber(vals[vals.length - 1]?.value) : null;
          if (latest !== null) {
            periodReach = Math.round(latest);
            gotInsights = true;
            if (safeDays > 28) {
              limitations.push(
                "Facebook unique reach uses Meta's de-duplicated trailing 28-day window (`days_28`) to avoid double-counting repeat viewers."
              );
            }
          }
        }
      }

      limitations.push(
        "Legacy `total_video_views_unique` and `page_fans` metrics are deprecated by Meta and excluded."
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
      limitations.push(msg);
      warnings.push(`Facebook (${acc.account_name}): ${msg}`);
    }

    insights.push({
      socialAccountId: acc.id,
      platform: "facebook",
      channelName: acc.account_name,
      channelAvatarUrl: sanitizeSafeHttpsUrl(acc.account_avatar_url),
      handleOrUrl: null,
      followers,
      follows: null,
      videoCount: null,
      lifetimeViews: null,
      periodDays: safeDays,
      periodViews,
      periodReach,
      periodAccountsEngaged: null,
      periodInteractions,
      periodWatchTimeMinutes: null,
      periodAvgViewDurationSeconds: null,
      periodAvgRetentionPercent: null,
      periodSubscribersGained: null,
      periodSubscribersLost: null,
      insightsStatus: gotInsights ? "full" : followers !== null ? "partial" : "limited",
      limitations,
    });
  });

  return { insights, warnings };
}

/**
 * Fetches recent media published on an owned Instagram Professional account or Facebook Page
 * (including posts uploaded outside Social-Hub) with full real Insights.
 */
export async function fetchMetaRecentChannelMedia(
  socialAccountId: string,
  platform: "instagram" | "facebook",
  platformAccountId: string,
  limit = 20,
  userId?: string
): Promise<MetaRecentMediaItem[]> {
  const safeLimit = Math.min(25, Math.max(1, Math.floor(limit)));
  const { accessToken } = await getValidMetaToken(socialAccountId, platform, userId);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
  const encId = encodeURIComponent(platformAccountId);

  if (platform === "instagram") {
    let activeHost = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
    const fields = encodeURIComponent("id,caption,media_type,timestamp,permalink,thumbnail_url,like_count,comments_count");
    let res = await fetch(`${activeHost}/${encId}/media?fields=${fields}&limit=${safeLimit}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const igHost = `https://graph.instagram.com/${META_GRAPH_VERSION}`;
      const directRes = await fetch(`${igHost}/${encId}/media?fields=${fields}&limit=${safeLimit}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (directRes?.ok) {
        activeHost = igHost;
        res = directRes;
      }
    }
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      await deactivateMetaAccountIfRevoked(socialAccountId, errJson);
      throw new Error(`Instagram media list failed on ${activeHost} (HTTP ${res.status}).`);
    }
    const json = (await res.json().catch(() => null)) as {
      data?: Array<Record<string, unknown>>;
    } | null;
    const rows = Array.isArray(json?.data) ? json!.data : [];
    const mediaIds = rows
      .map((r) => (typeof r.id === "string" ? r.id : ""))
      .filter(Boolean);

    const statsRes = await fetchInstagramReelStats(
      mediaIds.map((mediaId) => ({ mediaId, socialAccountId })),
      userId
    );

    return rows
      .filter((r) => typeof r.id === "string")
      .map((r) => {
        const id = r.id as string;
        const st = statsRes.stats[id];
        const caption = typeof r.caption === "string" ? r.caption.trim() : "";
        return {
          mediaId: id,
          title: caption ? caption.slice(0, 120) : String(r.media_type || "Instagram Media"),
          publishedAt: typeof r.timestamp === "string" ? r.timestamp : null,
          views: st?.views ?? 0,
          likes: st?.likes ?? toSafeCount(r.like_count),
          comments: st?.comments ?? toSafeCount(r.comments_count),
          shares: st?.shares ?? 0,
          reach: st?.reach ?? null,
          saved: st?.saved ?? null,
          totalInteractions: st?.totalInteractions ?? null,
          avgWatchTimeSeconds: st?.avgWatchTimeSeconds ?? null,
          durationSeconds: null,
          retentionPercent: null,
          thumbnailUrl:
            st?.thumbnailUrl ?? sanitizeSafeHttpsUrl(r.thumbnail_url as string | null),
          permalink: st?.permalink ?? sanitizeSafeHttpsUrl(r.permalink as string | null),
        };
      });
  }

  // Facebook Page videos
  const fbFields = encodeURIComponent(
    "id,title,description,created_time,length,picture,permalink_url"
  );
  const res = await fetch(
    `https://graph.facebook.com/${META_GRAPH_VERSION}/${encId}/videos?fields=${fbFields}&limit=${safeLimit}`,
    { headers, signal: AbortSignal.timeout(10_000) }
  );
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    await deactivateMetaAccountIfRevoked(socialAccountId, errJson);
    throw new Error(`Facebook Page videos list failed (HTTP ${res.status}).`);
  }
  const json = (await res.json().catch(() => null)) as {
    data?: Array<Record<string, unknown>>;
  } | null;
  const rows = Array.isArray(json?.data) ? json!.data : [];
  const videoIds = rows
    .map((r) => (typeof r.id === "string" ? r.id : ""))
    .filter(Boolean);

  const statsRes = await fetchFacebookVideoStats(
    videoIds.map((videoId) => ({ videoId, socialAccountId })),
    userId
  );

  return rows
    .filter((r) => typeof r.id === "string")
    .map((r) => {
      const id = r.id as string;
      const st = statsRes.stats[id];
      const title =
        typeof r.title === "string" && r.title.trim()
          ? r.title.trim()
          : typeof r.description === "string" && r.description.trim()
          ? r.description.trim().slice(0, 120)
          : "Facebook Video";
      return {
        mediaId: id,
        title,
        publishedAt: typeof r.created_time === "string" ? r.created_time : null,
        views: st?.views ?? 0,
        likes: st?.likes ?? 0,
        comments: st?.comments ?? 0,
        shares: st?.shares ?? 0,
        reach: null,
        saved: null,
        totalInteractions: null,
        avgWatchTimeSeconds: st?.avgWatchTimeSeconds ?? null,
        durationSeconds: st?.durationSeconds ?? toSafeNumber(r.length),
        retentionPercent: st?.retentionPercent ?? null,
        thumbnailUrl: st?.thumbnailUrl ?? sanitizeSafeHttpsUrl(r.picture as string | null),
        permalink: st?.permalink ?? sanitizeSafeHttpsUrl(
          typeof r.permalink_url === "string"
            ? r.permalink_url.startsWith("/")
              ? `https://www.facebook.com${r.permalink_url}`
              : r.permalink_url
            : null
        ),
      };
    });
}
