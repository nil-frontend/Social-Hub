"use server";

import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { fetchYouTubeVideoStats } from "@/lib/analytics/youtube-stats";
import { fetchFacebookVideoStats, fetchInstagramReelStats } from "@/lib/analytics/meta-stats";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { sanitizeSafeHttpUrl, sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type {
  AnalyticsSummary,
  VideoAnalyticsItem,
  TimelinePoint,
  PlatformShare,
  ReleaseSlot,
  TimeRangeOption,
} from "@/types/analytics";
import type { Platform } from "@/types/database";

const STARTER_RELEASE_SLOTS: ReleaseSlot[] = [
  {
    day: "Tuesday",
    timeSlot: "6:00 PM - 8:30 PM",
    score: 94,
    recommended: true,
    isEstimated: true,
  },
  {
    day: "Thursday",
    timeSlot: "7:00 PM - 9:00 PM",
    score: 88,
    recommended: true,
    isEstimated: true,
  },
  {
    day: "Saturday",
    timeSlot: "11:00 AM - 1:30 PM",
    score: 82,
    recommended: false,
    isEstimated: true,
  },
];

interface ResolvedLiveTask {
  id: string;
  platform: Platform;
  videoId: string;
  title: string;
  channelName: string;
  channelAvatarUrl: string | null;
  draftThumbnailUrl: string | null;
  socialAccountId: string;
  publishedAt: string;
  publishedMs: number;
  platformVideoUrl: string | null;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? val[0] ?? null : val;
}

function sanitizeTimeZone(rawTimeZone?: string): string {
  if (!rawTimeZone || typeof rawTimeZone !== "string" || rawTimeZone.length > 64) {
    return "UTC";
  }
  try {
    Intl.DateTimeFormat("en-US", { timeZone: rawTimeZone });
    return rawTimeZone;
  } catch {
    return "UTC";
  }
}

/**
 * Server action to fetch comprehensive cross-platform metrics, view trajectories,
 * and leaderboard rankings for the authenticated creator.
 */
export async function getCrossPlatformAnalyticsAction(
  timeRange: TimeRangeOption = "30d",
  requestedTimeZone?: string
): Promise<AnalyticsSummary> {
  const timeZone = sanitizeTimeZone(requestedTimeZone);

  const defaultSummary: AnalyticsSummary = {
    totalViews: 0,
    totalLikes: 0,
    totalComments: 0,
    totalShares: 0,
    averageEngagementRate: 0,
    topPlatform: null,
    topChannel: "No published videos",
    dailyTimeline: generateEmptyTimeline(timeRange, timeZone),
    platformShares: [
      { platform: "youtube", views: 0, percentage: 0 },
      { platform: "facebook", views: 0, percentage: 0 },
      { platform: "instagram", views: 0, percentage: 0 },
    ],
    topVideos: [],
    bestReleaseSlots: STARTER_RELEASE_SLOTS,
    slotsDerivedFromData: false,
  };

  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return defaultSummary;
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.ANALYTICS_READ, `user:${user.id}:analytics`);
    if (!rl.allowed) {
      return {
        ...defaultSummary,
        syncWarnings: [
          `Analytics refresh rate limit reached — please wait ${rl.retryAfterSeconds}s and retry.`,
        ],
      };
    }

    const supabase = await createClient();

    // 1. Fetch published & scheduled tasks with an external platform_video_id.
    //    YouTube and Facebook natively publish scheduled drops without updating `status`
    //    back to `published` in Postgres, so we resolve effective live state identically
    //    to History and Calendar via `resolveEffectiveTaskStatus`.
    const { data: rawTasks, error: tasksError } = await supabase
      .from("publish_tasks")
      .select(`
        id,
        social_account_id,
        status,
        platform_video_id,
        platform_video_url,
        scheduled_publish_at,
        completed_at,
        created_at,
        social_accounts (
          id,
          account_name,
          account_avatar_url,
          platform
        ),
        video_drafts (
          title,
          thumbnail_url,
          created_at,
          scheduled_publish_at
        )
      `)
      .eq("user_id", user.id)
      .in("status", ["published", "scheduled"])
      .not("platform_video_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(250);

    if (tasksError || !rawTasks || rawTasks.length === 0) {
      return defaultSummary;
    }

    const nowMs = Date.now();
    const liveTasks: ResolvedLiveTask[] = [];

    for (const row of rawTasks as any[]) {
      const vid = typeof row.platform_video_id === "string" ? row.platform_video_id.trim() : "";
      if (!vid) continue;

      const account = unwrapSingle<any>(row.social_accounts);
      const draft = unwrapSingle<any>(row.video_drafts);
      const platform = (account?.platform as Platform) || "youtube";

      const effectiveScheduledAt: string | null =
        row.scheduled_publish_at || draft?.scheduled_publish_at || null;

      const effectiveStatus = resolveEffectiveTaskStatus({
        status: row.status,
        platform,
        scheduledPublishAt: effectiveScheduledAt,
        nowMs,
      });

      if (effectiveStatus !== "published") {
        continue;
      }

      const publishedAt: string =
        row.completed_at || effectiveScheduledAt || row.created_at;
      const parsedMs = new Date(publishedAt).getTime();
      const publishedMs = Number.isNaN(parsedMs) ? nowMs : parsedMs;

      liveTasks.push({
        id: row.id,
        platform,
        videoId: vid,
        title: draft?.title || "Untitled Video",
        channelName: account?.account_name || "Connected Channel",
        channelAvatarUrl: account?.account_avatar_url || null,
        draftThumbnailUrl: draft?.thumbnail_url || null,
        socialAccountId: row.social_account_id,
        publishedAt,
        publishedMs,
        platformVideoUrl: row.platform_video_url || null,
      });
    }

    if (liveTasks.length === 0) {
      return defaultSummary;
    }

    // Sort newest live release first
    liveTasks.sort((a, b) => b.publishedMs - a.publishedMs);

    // 2. Partition into current period + optional prior period (for honest % deltas)
    const daysLimit =
      timeRange === "7d" ? 7 : timeRange === "30d" ? 30 : timeRange === "90d" ? 90 : null;
    const periodMs = daysLimit ? daysLimit * 24 * 3600 * 1000 : null;
    const cutoffTime = periodMs ? nowMs - periodMs : 0;
    const priorCutoffTime = periodMs ? nowMs - 2 * periodMs : 0;

    const currentRows =
      timeRange === "all"
        ? liveTasks
        : liveTasks.filter((t) => t.publishedMs >= cutoffTime);

    const priorRows =
      timeRange === "all"
        ? []
        : liveTasks.filter(
            (t) => t.publishedMs >= priorCutoffTime && t.publishedMs < cutoffTime
          );

    // Prioritize current window inside bounded 100-item upstream fan-out
    const boundedCurrentRows = currentRows.slice(0, 100);
    const remainingBudget = Math.max(0, 100 - boundedCurrentRows.length);
    const boundedPriorRows = priorRows.slice(0, remainingBudget);
    const rowsToFetch = [...boundedCurrentRows, ...boundedPriorRows];

    // 3. Separate by platform for live statistics fetching
    const ytItems: { videoId: string; socialAccountId: string }[] = [];
    const fbItems: { videoId: string; socialAccountId: string }[] = [];
    const igItems: { mediaId: string; socialAccountId: string }[] = [];

    for (const t of rowsToFetch) {
      if (t.platform === "youtube") {
        ytItems.push({ videoId: t.videoId, socialAccountId: t.socialAccountId });
      } else if (t.platform === "facebook") {
        fbItems.push({ videoId: t.videoId, socialAccountId: t.socialAccountId });
      } else if (t.platform === "instagram") {
        igItems.push({ mediaId: t.videoId, socialAccountId: t.socialAccountId });
      }
    }

    // 4. Batch fetch live statistics across all 3 platforms in parallel
    const [ytResult, fbResult, igResult] = await Promise.all([
      fetchYouTubeVideoStats(ytItems, user.id),
      fetchFacebookVideoStats(fbItems, user.id),
      fetchInstagramReelStats(igItems, user.id),
    ]);

    const ytStats = ytResult.stats;
    const fbStats = fbResult.stats;
    const igStats = igResult.stats;

    const mapTaskToItem = (t: ResolvedLiveTask): VideoAnalyticsItem => {
      let views = 0;
      let likes = 0;
      let comments = 0;
      let shares = 0;
      let remoteThumb: string | null = null;
      let remoteUrl: string | null = null;

      if (t.platform === "youtube" && ytStats[t.videoId]) {
        views = ytStats[t.videoId].views;
        likes = ytStats[t.videoId].likes;
        comments = ytStats[t.videoId].comments;
        remoteThumb = ytStats[t.videoId].thumbnailUrl;
        remoteUrl = `https://youtu.be/${encodeURIComponent(t.videoId)}`;
      } else if (t.platform === "facebook" && fbStats[t.videoId]) {
        views = fbStats[t.videoId].views;
        likes = fbStats[t.videoId].likes;
        comments = fbStats[t.videoId].comments;
        shares = fbStats[t.videoId].shares;
        remoteThumb = fbStats[t.videoId].thumbnailUrl;
        remoteUrl = fbStats[t.videoId].permalink;
      } else if (t.platform === "instagram" && igStats[t.videoId]) {
        views = igStats[t.videoId].views;
        likes = igStats[t.videoId].likes;
        comments = igStats[t.videoId].comments;
        shares = igStats[t.videoId].shares;
        remoteThumb = igStats[t.videoId].thumbnailUrl;
        remoteUrl = igStats[t.videoId].permalink;
      }

      const safeDraftThumb = sanitizeSafeHttpsUrl(t.draftThumbnailUrl);
      const safePlatformUrl =
        sanitizeSafeHttpUrl(t.platformVideoUrl) ||
        remoteUrl ||
        (t.platform === "youtube"
          ? `https://youtu.be/${encodeURIComponent(t.videoId)}`
          : null);

      return {
        id: t.id,
        videoId: t.videoId,
        title: t.title,
        platform: t.platform,
        channelName: t.channelName,
        channelAvatarUrl: t.channelAvatarUrl,
        thumbnailUrl: safeDraftThumb || remoteThumb,
        publishedAt: t.publishedAt,
        views,
        likes,
        comments,
        shares,
        watchTimeMinutes: Math.round(views * 1.8),
        platformUrl: safePlatformUrl,
      };
    };

    const videoItems = boundedCurrentRows.map(mapTaskToItem);
    const priorItems = boundedPriorRows.map(mapTaskToItem);

    // 5. Aggregate current period totals
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let totalShares = 0;

    const viewsByPlatform: Record<Platform, number> = {
      youtube: 0,
      facebook: 0,
      instagram: 0,
    };
    const scoreByPlatform: Record<Platform, number> = {
      youtube: 0,
      facebook: 0,
      instagram: 0,
    };

    const scoreByChannel: Record<string, { views: number; engagement: number }> = {};

    for (const v of videoItems) {
      totalViews += v.views;
      totalLikes += v.likes;
      totalComments += v.comments;
      totalShares += v.shares;

      const engagement = v.likes + v.comments + v.shares;
      viewsByPlatform[v.platform] += v.views;
      scoreByPlatform[v.platform] += v.views * 1000 + engagement + 1;

      if (!scoreByChannel[v.channelName]) {
        scoreByChannel[v.channelName] = { views: 0, engagement: 0 };
      }
      scoreByChannel[v.channelName].views += v.views;
      scoreByChannel[v.channelName].engagement += engagement;
    }

    const totalEngagement = totalLikes + totalComments + totalShares;
    const averageEngagementRate =
      totalViews > 0
        ? parseFloat(((totalEngagement / totalViews) * 100).toFixed(1))
        : 0;

    // Real period-over-period comparisons (omitted when prior window lacks data)
    let viewsTrendPercentage: number | undefined;
    let engagementTrendPercentage: number | undefined;
    let engagementRateTrendPercentage: number | undefined;

    if (priorItems.length > 0 && timeRange !== "all") {
      let priorViews = 0;
      let priorEngagement = 0;
      for (const p of priorItems) {
        priorViews += p.views;
        priorEngagement += p.likes + p.comments + p.shares;
      }

      if (priorViews > 0) {
        viewsTrendPercentage = parseFloat(
          (((totalViews - priorViews) / priorViews) * 100).toFixed(1)
        );
        const priorRate = (priorEngagement / priorViews) * 100;
        engagementRateTrendPercentage = parseFloat(
          (averageEngagementRate - priorRate).toFixed(1)
        );
      }

      if (priorEngagement > 0) {
        engagementTrendPercentage = parseFloat(
          (((totalEngagement - priorEngagement) / priorEngagement) * 100).toFixed(1)
        );
      }
    }

    // Determine Top Platform & Top Channel cleanly
    const topPlatform: Platform | null =
      videoItems.length > 0
        ? (Object.keys(scoreByPlatform) as Platform[]).reduce((a, b) =>
            scoreByPlatform[a] >= scoreByPlatform[b] ? a : b
          )
        : null;

    const topChannel =
      Object.keys(scoreByChannel).length > 0
        ? Object.entries(scoreByChannel).sort((a, b) => {
            if (b[1].views !== a[1].views) return b[1].views - a[1].views;
            return b[1].engagement - a[1].engagement;
          })[0][0]
        : "No published videos";

    const platformShares: PlatformShare[] = [
      {
        platform: "youtube",
        views: viewsByPlatform.youtube,
        percentage:
          totalViews > 0
            ? Math.round((viewsByPlatform.youtube / totalViews) * 100)
            : 0,
      },
      {
        platform: "facebook",
        views: viewsByPlatform.facebook,
        percentage:
          totalViews > 0
            ? Math.round((viewsByPlatform.facebook / totalViews) * 100)
            : 0,
      },
      {
        platform: "instagram",
        views: viewsByPlatform.instagram,
        percentage:
          totalViews > 0
            ? Math.round((viewsByPlatform.instagram / totalViews) * 100)
            : 0,
      },
    ];

    // 6. Build Daily Timeline & Release Slots
    const timeline = buildDailyTimeline(videoItems, timeRange, timeZone);
    const { slots, derivedFromData } = computeOptimalReleaseSlots(videoItems, timeZone);

    // Sort Top Videos by views descending, breaking ties by engagement
    const topVideos = [...videoItems].sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      return b.likes + b.comments + b.shares - (a.likes + a.comments + a.shares);
    });

    // 7. Collect actionable sync diagnostics cleanly
    const syncWarningsSet = new Set<string>([
      ...ytResult.warnings,
      ...fbResult.warnings,
      ...igResult.warnings,
    ]);
    const insightsLimitedPlatforms: Platform[] = [];

    if (igResult.missingInsightsPermission) {
      insightsLimitedPlatforms.push("instagram");
      syncWarningsSet.add(
        "Instagram Likes & Comments are live, while Instagram Reel Views & Shares require the instagram_manage_insights permission in Meta Login Config (reconnect Instagram in Channels after enabling it)."
      );
    }

    if (fbResult.missingInsightsPermission) {
      insightsLimitedPlatforms.push("facebook");
      syncWarningsSet.add(
        "Facebook Likes & Comments are live, while deep Page video insights require read_insights Page access."
      );
    }

    return {
      totalViews,
      totalLikes,
      totalComments,
      totalShares,
      averageEngagementRate,
      topPlatform,
      topChannel,
      viewsTrendPercentage,
      engagementTrendPercentage,
      engagementRateTrendPercentage,
      dailyTimeline: timeline,
      platformShares,
      topVideos,
      bestReleaseSlots: slots,
      slotsDerivedFromData: derivedFromData,
      syncWarnings: syncWarningsSet.size > 0 ? Array.from(syncWarningsSet) : undefined,
      insightsLimitedPlatforms:
        insightsLimitedPlatforms.length > 0 ? insightsLimitedPlatforms : undefined,
    };
  } catch (err) {
    console.error("Exception in getCrossPlatformAnalyticsAction:", err);
    return defaultSummary;
  }
}

/* -------------------------------------------------------------------------- */
/* Timeline & Release Slot Helpers                                            */
/* -------------------------------------------------------------------------- */

function getDayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getShortDayLabel(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(date);
}

function resolveTimelineDaysCount(
  videos: VideoAnalyticsItem[],
  timeRange: TimeRangeOption
): number {
  if (timeRange === "7d") return 7;
  if (timeRange === "30d") return 30;
  if (timeRange === "90d") return 90;

  let earliestMs = Date.now();
  for (const v of videos) {
    const ms = new Date(v.publishedAt).getTime();
    if (!Number.isNaN(ms) && ms < earliestMs) {
      earliestMs = ms;
    }
  }
  const spanDays = Math.ceil((Date.now() - earliestMs) / (24 * 3600 * 1000)) + 1;
  return Math.min(365, Math.max(30, spanDays));
}

function buildDailyTimeline(
  videos: VideoAnalyticsItem[],
  timeRange: TimeRangeOption,
  timeZone: string
): TimelinePoint[] {
  const daysCount = resolveTimelineDaysCount(videos, timeRange);
  const now = Date.now();
  const timeline: TimelinePoint[] = [];

  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now - i * 24 * 3600 * 1000);
    timeline.push({
      date: getShortDayLabel(d, timeZone),
      rawDate: getDayKey(d, timeZone),
      youtube: 0,
      facebook: 0,
      instagram: 0,
      total: 0,
    });
  }

  const byRawDate: Record<string, TimelinePoint> = {};
  for (const pt of timeline) {
    byRawDate[pt.rawDate] = pt;
  }

  for (const v of videos) {
    const d = new Date(v.publishedAt);
    if (Number.isNaN(d.getTime())) continue;
    const rawKey = getDayKey(d, timeZone);

    if (byRawDate[rawKey]) {
      byRawDate[rawKey][v.platform] += v.views;
      byRawDate[rawKey].total += v.views;
    }
  }

  return timeline;
}

function generateEmptyTimeline(
  timeRange: TimeRangeOption,
  timeZone: string
): TimelinePoint[] {
  return buildDailyTimeline([], timeRange, timeZone);
}

const RELEASE_WINDOWS: { label: string; match: (hour: number) => boolean }[] = [
  { label: "6:00 AM - 9:00 AM", match: (h) => h >= 6 && h < 9 },
  { label: "9:00 AM - 12:00 PM", match: (h) => h >= 9 && h < 12 },
  { label: "12:00 PM - 3:00 PM", match: (h) => h >= 12 && h < 15 },
  { label: "3:00 PM - 6:00 PM", match: (h) => h >= 15 && h < 18 },
  { label: "6:00 PM - 9:00 PM", match: (h) => h >= 18 && h < 21 },
  { label: "9:00 PM - 12:00 AM", match: (h) => h >= 21 || h < 6 },
];

function computeOptimalReleaseSlots(
  videos: VideoAnalyticsItem[],
  timeZone: string
): { slots: ReleaseSlot[]; derivedFromData: boolean } {
  const scoredVideos = videos.filter(
    (v) => v.views > 0 || v.likes > 0 || v.comments > 0 || v.shares > 0
  );

  if (scoredVideos.length < 3) {
    return { slots: STARTER_RELEASE_SLOTS, derivedFromData: false };
  }

  const dayFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  });
  const hourFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hour12: false,
  });

  const buckets = new Map<
    string,
    { day: string; timeSlot: string; totalWeight: number; count: number }
  >();

  for (const v of scoredVideos) {
    const d = new Date(v.publishedAt);
    if (Number.isNaN(d.getTime())) continue;

    const day = dayFormatter.format(d);
    const hourNum = Number(hourFormatter.format(d)) % 24;
    const windowObj =
      RELEASE_WINDOWS.find((w) => w.match(hourNum)) || RELEASE_WINDOWS[2];

    const key = `${day}|${windowObj.label}`;
    const weight = v.views + v.likes * 6 + v.comments * 12 + v.shares * 15;
    const existing = buckets.get(key) || {
      day,
      timeSlot: windowObj.label,
      totalWeight: 0,
      count: 0,
    };
    existing.totalWeight += weight;
    existing.count += 1;
    buckets.set(key, existing);
  }

  const ranked = Array.from(buckets.values())
    .map((b) => ({
      day: b.day,
      timeSlot: b.timeSlot,
      avgWeight: b.totalWeight / b.count,
    }))
    .sort((a, b) => b.avgWeight - a.avgWeight);

  if (ranked.length === 0) {
    return { slots: STARTER_RELEASE_SLOTS, derivedFromData: false };
  }

  const topWeight = Math.max(ranked[0].avgWeight, 1);
  const top3: ReleaseSlot[] = ranked.slice(0, 3).map((entry, idx) => ({
    day: entry.day,
    timeSlot: entry.timeSlot,
    score: Math.max(55, Math.min(99, Math.round((entry.avgWeight / topWeight) * 96))),
    recommended: idx < 2,
    isEstimated: false,
  }));

  return { slots: top3, derivedFromData: true };
}
