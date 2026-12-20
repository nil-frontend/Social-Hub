import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type { ChannelInsightsItem } from "@/types/analytics";

export interface YouTubeVideoStats {
  videoId: string;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  privacyStatus?: string;
}

export interface YouTubeStatsBatchResult {
  stats: Record<string, YouTubeVideoStats>;
  warnings: string[];
}

export interface YouTubeRecentVideoItem {
  videoId: string;
  title: string;
  publishedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number | null;
  privacyStatus: string | null;
  thumbnailUrl: string | null;
  watchUrl: string;
}

function toSafeCount(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

function toSafeNullableNumber(raw: unknown): number | null {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Parses YouTube ISO-8601 duration strings (e.g. `PT1H2M30S`, `PT45S`) into seconds.
 */
export function parseIsoDurationSeconds(iso?: string | null): number | null {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const total = days * 86400 + hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total > 0 ? total : null;
}

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    await Promise.allSettled(items.slice(i, i + batchSize).map(worker));
  }
}

function formatDateYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Fetches real-time statistics, durations, thumbnails, and status from YouTube Data API v3
 * for an array of uploaded/published video IDs grouped by channel.
 */
export async function fetchYouTubeVideoStats(
  items: { videoId: string; socialAccountId: string }[],
  userId?: string
): Promise<YouTubeStatsBatchResult> {
  const stats: Record<string, YouTubeVideoStats> = Object.create(null);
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
        const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,status,contentDetails&id=${chunk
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
            durationSeconds: parseIsoDurationSeconds(item.contentDetails?.duration),
            thumbnailUrl: sanitizeSafeHttpsUrl(rawThumb),
            privacyStatus:
              typeof item.status?.privacyStatus === "string"
                ? item.status.privacyStatus
                : undefined,
          };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 160) : "Unknown error";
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

/**
 * Fetches real YouTube channel-level statistics (`youtube.readonly`) and
 * opportunistically probes YouTube Analytics API v2 (retention, watch time,
 * subscriber gains/losses) if `yt-analytics.readonly` is granted.
 */
export async function fetchYouTubeChannelInsights(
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

  const safeDays = Math.min(365, Math.max(1, Math.floor(periodDays)));
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - safeDays * 24 * 3600 * 1000);
  const startStr = formatDateYmd(startDate);
  const endStr = formatDateYmd(endDate);

  await runInBatches(accounts, 4, async (acc) => {
    const limitations: string[] = [];
    let followers: number | null = null;
    let videoCount: number | null = null;
    let lifetimeViews: number | null = null;
    let handleOrUrl: string | null = null;
    let periodViews: number | null = null;
    let periodWatchTimeMinutes: number | null = null;
    let periodAvgViewDurationSeconds: number | null = null;
    let periodAvgRetentionPercent: number | null = null;
    let periodSubscribersGained: number | null = null;
    let periodSubscribersLost: number | null = null;
    let hasAnalytics = false;

    try {
      const accessToken = await getValidAccessToken(acc.id, userId);
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      };

      const chUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${encodeURIComponent(
        acc.platform_account_id
      )}`;
      const chRes = await fetch(chUrl, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });

      if (chRes.ok) {
        const chJson = await chRes.json().catch(() => null);
        const ch = chJson?.items?.[0];
        if (ch) {
          const st = ch.statistics || {};
          followers = st.hiddenSubscriberCount
            ? null
            : st.subscriberCount !== undefined
            ? toSafeCount(st.subscriberCount)
            : null;
          if (st.hiddenSubscriberCount) {
            limitations.push("Subscriber count is hidden in YouTube Studio.");
          }
          lifetimeViews =
            st.viewCount !== undefined ? toSafeCount(st.viewCount) : null;
          videoCount =
            st.videoCount !== undefined ? toSafeCount(st.videoCount) : null;
          handleOrUrl =
            typeof ch.snippet?.customUrl === "string"
              ? ch.snippet.customUrl
              : null;
        }
      } else {
        limitations.push(`YouTube channel stats returned HTTP ${chRes.status}.`);
      }

      // Opportunistically probe YouTube Analytics API v2 (one call per channel).
      // Works only if `yt-analytics.readonly` scope is granted on the token.
      const yaUrl =
        `https://youtubeanalytics.googleapis.com/v2/reports` +
        `?ids=channel==MINE` +
        `&startDate=${startStr}&endDate=${endStr}` +
        `&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost`;

      const yaRes = await fetch(yaUrl, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);

      if (yaRes?.ok) {
        const yaJson = await yaRes.json().catch(() => null);
        const row = Array.isArray(yaJson?.rows) ? yaJson.rows[0] : null;
        if (Array.isArray(row) && row.length >= 6) {
          hasAnalytics = true;
          periodViews = toSafeNullableNumber(row[0]);
          periodWatchTimeMinutes =
            toSafeNullableNumber(row[1]) !== null
              ? Math.round(Number(row[1]) * 10) / 10
              : null;
          periodAvgViewDurationSeconds =
            toSafeNullableNumber(row[2]) !== null
              ? Math.round(Number(row[2]) * 10) / 10
              : null;
          periodAvgRetentionPercent =
            toSafeNullableNumber(row[3]) !== null
              ? Math.round(Number(row[3]) * 10) / 10
              : null;
          periodSubscribersGained =
            toSafeNullableNumber(row[4]) !== null ? Math.trunc(Number(row[4])) : null;
          periodSubscribersLost =
            toSafeNullableNumber(row[5]) !== null ? Math.trunc(Number(row[5])) : null;
        }
      } else if (yaRes && (yaRes.status === 401 || yaRes.status === 403)) {
        limitations.push(
          "YouTube retention %, real watch time, and subscribers gained/lost require the `yt-analytics.readonly` OAuth scope (reconnect this YouTube channel in Channels to grant it)."
        );
      } else if (yaRes) {
        limitations.push(`YouTube Analytics API unavailable (HTTP ${yaRes.status}).`);
      }

      // Honest note on CTR / impressions (never exposed via standard YouTube Data/Analytics v2)
      limitations.push(
        "Impressions & thumbnail CTR are not exposed by YouTube Data API v3 or Analytics API v2."
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.slice(0, 140) : "Unknown error";
      limitations.push(msg);
      warnings.push(`YouTube (${acc.account_name}): ${msg}`);
    }

    insights.push({
      socialAccountId: acc.id,
      platform: "youtube",
      channelName: acc.account_name,
      channelAvatarUrl: sanitizeSafeHttpsUrl(acc.account_avatar_url),
      handleOrUrl,
      followers,
      follows: null,
      videoCount,
      lifetimeViews,
      periodDays: safeDays,
      periodViews,
      periodReach: null,
      periodAccountsEngaged: null,
      periodInteractions: null,
      periodWatchTimeMinutes,
      periodAvgViewDurationSeconds,
      periodAvgRetentionPercent,
      periodSubscribersGained,
      periodSubscribersLost,
      insightsStatus: hasAnalytics ? "full" : followers !== null ? "partial" : "limited",
      limitations,
    });
  });

  return { insights, warnings };
}

/**
 * Fetches recent videos uploaded anywhere on an owned YouTube channel (including
 * videos uploaded outside Social-Hub) via its `uploads` playlist.
 */
export async function fetchYouTubeRecentChannelVideos(
  socialAccountId: string,
  channelId: string,
  limit = 20,
  userId?: string
): Promise<YouTubeRecentVideoItem[]> {
  const safeLimit = Math.min(25, Math.max(1, Math.floor(limit)));
  const accessToken = await getValidAccessToken(socialAccountId, userId);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };

  const chRes = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=${encodeURIComponent(
      channelId
    )}`,
    { headers, signal: AbortSignal.timeout(10_000) }
  );
  if (!chRes.ok) {
    throw new Error(`YouTube channel lookup failed (HTTP ${chRes.status}).`);
  }
  const chJson = await chRes.json().catch(() => null);
  const uploadsPlaylistId =
    chJson?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylistId || typeof uploadsPlaylistId !== "string") {
    return [];
  }

  const plRes = await fetch(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
      uploadsPlaylistId
    )}&maxResults=${safeLimit}`,
    { headers, signal: AbortSignal.timeout(10_000) }
  );
  if (!plRes.ok) {
    throw new Error(`YouTube uploads playlist lookup failed (HTTP ${plRes.status}).`);
  }
  const plJson = await plRes.json().catch(() => null);
  const rawItems: Array<{
    snippet?: { title?: string; publishedAt?: string };
    contentDetails?: { videoId?: string };
  }> = Array.isArray(plJson?.items) ? plJson.items : [];

  const videoIds = rawItems
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  if (videoIds.length === 0) return [];

  const statsRes = await fetchYouTubeVideoStats(
    videoIds.map((videoId) => ({ videoId, socialAccountId })),
    userId
  );

  return rawItems
    .filter((i) => typeof i.contentDetails?.videoId === "string")
    .map((i) => {
      const vid = i.contentDetails!.videoId!;
      const st = statsRes.stats[vid];
      return {
        videoId: vid,
        title: i.snippet?.title || "Untitled Video",
        publishedAt: i.snippet?.publishedAt || null,
        views: st?.views ?? 0,
        likes: st?.likes ?? 0,
        comments: st?.comments ?? 0,
        durationSeconds: st?.durationSeconds ?? null,
        privacyStatus: st?.privacyStatus ?? null,
        thumbnailUrl: st?.thumbnailUrl ?? null,
        watchUrl: `https://youtu.be/${encodeURIComponent(vid)}`,
      };
    });
}

export interface YouTubeRetentionPoint {
  elapsedVideoTimeRatio: number; // 0.01 .. 1.00
  audienceWatchRatio: number; // e.g. 0.42 = 42% still watching (loops can exceed 1.0)
  relativeRetentionPerformance: number | null; // 0.0 .. 1.0 vs similar videos
}

/**
 * Fetches a real YouTube audience retention curve (`elapsedVideoTimeRatio` ->
 * `audienceWatchRatio` + `relativeRetentionPerformance`) using YouTube Analytics API v2.
 * Requires the `yt-analytics.readonly` scope.
 */
export async function fetchYouTubeVideoRetentionCurve(
  socialAccountId: string,
  videoId: string,
  days = 90,
  userId?: string
): Promise<{
  videoId: string;
  startDate: string;
  endDate: string;
  points: YouTubeRetentionPoint[];
  summary: {
    views: number | null;
    estimatedMinutesWatched: number | null;
    averageViewDurationSeconds: number | null;
    averageViewPercentage: number | null;
  };
  limitations: string[];
}> {
  const cleanVideoId = videoId.trim();
  if (!YOUTUBE_VIDEO_ID_RE.test(cleanVideoId)) {
    throw new Error("Invalid YouTube videoId format.");
  }
  const safeDays = Math.min(365, Math.max(7, Math.floor(days)));
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - safeDays * 24 * 3600 * 1000);
  const startStr = formatDateYmd(startDate);
  const endStr = formatDateYmd(endDate);
  const accessToken = await getValidAccessToken(socialAccountId, userId);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
  const limitations: string[] = [];

  const curveUrl =
    `https://youtubeanalytics.googleapis.com/v2/reports` +
    `?ids=channel==MINE` +
    `&startDate=${startStr}&endDate=${endStr}` +
    `&dimensions=elapsedVideoTimeRatio` +
    `&metrics=audienceWatchRatio,relativeRetentionPerformance` +
    `&filters=video==${encodeURIComponent(cleanVideoId)}`;

  const summaryUrl =
    `https://youtubeanalytics.googleapis.com/v2/reports` +
    `?ids=channel==MINE` +
    `&startDate=${startStr}&endDate=${endStr}` +
    `&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage` +
    `&filters=video==${encodeURIComponent(cleanVideoId)}`;

  const [curveRes, sumRes] = await Promise.all([
    fetch(curveUrl, { headers, signal: AbortSignal.timeout(10_000) }),
    fetch(summaryUrl, { headers, signal: AbortSignal.timeout(10_000) }),
  ]);

  if (curveRes.status === 401 || curveRes.status === 403) {
    throw new Error(
      "YouTube Analytics retention requires the yt-analytics.readonly scope. Reconnect this YouTube channel in Channels."
    );
  }

  const points: YouTubeRetentionPoint[] = [];
  if (curveRes.ok) {
    const curveJson = await curveRes.json().catch(() => null);
    const rows = Array.isArray(curveJson?.rows) ? curveJson.rows : [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const elapsed = Number(row[0]);
      const watchRatio = Number(row[1]);
      if (!Number.isFinite(elapsed) || !Number.isFinite(watchRatio)) continue;
      const rel = row.length >= 3 && row[2] !== null && row[2] !== undefined ? Number(row[2]) : null;
      points.push({
        elapsedVideoTimeRatio: Math.round(elapsed * 1000) / 1000,
        audienceWatchRatio: Math.round(watchRatio * 10000) / 10000,
        relativeRetentionPerformance:
          rel !== null && Number.isFinite(rel) ? Math.round(rel * 10000) / 10000 : null,
      });
    }
    if (points.length === 0) {
      limitations.push(
        "YouTube has not finalized a retention curve for this video yet (usually takes 24-48h or requires sufficient views)."
      );
    }
  } else {
    limitations.push(`YouTube retention report returned HTTP ${curveRes.status}.`);
  }

  let views: number | null = null;
  let estimatedMinutesWatched: number | null = null;
  let averageViewDurationSeconds: number | null = null;
  let averageViewPercentage: number | null = null;
  if (sumRes.ok) {
    const sumJson = await sumRes.json().catch(() => null);
    const row = Array.isArray(sumJson?.rows) ? sumJson.rows[0] : null;
    if (Array.isArray(row) && row.length >= 4) {
      views = toSafeNullableNumber(row[0]);
      estimatedMinutesWatched =
        toSafeNullableNumber(row[1]) !== null ? Math.round(Number(row[1]) * 10) / 10 : null;
      averageViewDurationSeconds =
        toSafeNullableNumber(row[2]) !== null ? Math.round(Number(row[2]) * 10) / 10 : null;
      averageViewPercentage =
        toSafeNullableNumber(row[3]) !== null ? Math.round(Number(row[3]) * 10) / 10 : null;
    }
  } else {
    limitations.push(`YouTube summary report unavailable (HTTP ${sumRes.status}).`);
  }

  return {
    videoId: cleanVideoId,
    startDate: startStr,
    endDate: endStr,
    points,
    summary: {
      views,
      estimatedMinutesWatched,
      averageViewDurationSeconds,
      averageViewPercentage,
    },
    limitations,
  };
}
