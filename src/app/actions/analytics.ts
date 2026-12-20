"use server";

import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import {
  fetchYouTubeChannelInsights,
  fetchYouTubeVideoStats,
} from "@/lib/analytics/youtube-stats";
import {
  fetchFacebookPageInsights,
  fetchFacebookVideoStats,
  fetchInstagramAccountInsights,
  fetchInstagramReelStats,
} from "@/lib/analytics/meta-stats";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { sanitizeSafeHttpUrl, sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import {
  STARTER_RELEASE_SLOTS,
  buildDailyTimeline,
  computeOptimalReleaseSlots,
  sanitizeTimeZone,
} from "@/lib/analytics/time-buckets";
import type {
  AnalyticsSummary,
  VideoAnalyticsItem,
  PlatformShare,
  TimeRangeOption,
} from "@/types/analytics";
import type { Platform } from "@/types/database";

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
    dailyTimeline: buildDailyTimeline([], timeRange, timeZone),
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

    const periodDays =
      timeRange === "7d" ? 7 : timeRange === "30d" ? 30 : timeRange === "90d" ? 90 : 90;

    // Fetch active channels (safe non-secret columns only) for channel-level Insights
    const { data: activeChannels, error: channelsErr } = await supabase
      .from("social_accounts")
      .select("id, platform, platform_account_id, account_name, account_avatar_url")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .limit(30);

    if (channelsErr) {
      console.warn("Could not load active channels for channel insights:", channelsErr.message);
    }

    const channelList = (activeChannels || []) as Array<{
      id: string;
      platform: Platform;
      platform_account_id: string;
      account_name: string;
      account_avatar_url: string | null;
    }>;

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

    // 4. Batch fetch live video statistics AND channel-level insights in parallel
    const [ytResult, fbResult, igResult, ytChRes, fbChRes, igChRes] = await Promise.all([
      fetchYouTubeVideoStats(ytItems, user.id),
      fetchFacebookVideoStats(fbItems, user.id),
      fetchInstagramReelStats(igItems, user.id),
      fetchYouTubeChannelInsights(
        channelList.filter((c) => c.platform === "youtube"),
        periodDays,
        user.id
      ),
      fetchFacebookPageInsights(
        channelList.filter((c) => c.platform === "facebook"),
        periodDays,
        user.id
      ),
      fetchInstagramAccountInsights(
        channelList.filter((c) => c.platform === "instagram"),
        periodDays,
        user.id
      ),
    ]);

    const channelInsights = [
      ...ytChRes.insights,
      ...fbChRes.insights,
      ...igChRes.insights,
    ];

    const ytStats = ytResult.stats;
    const fbStats = fbResult.stats;
    const igStats = igResult.stats;

    const mapTaskToItem = (t: ResolvedLiveTask): VideoAnalyticsItem => {
      let views = 0;
      let likes = 0;
      let comments = 0;
      let shares = 0;
      let reach: number | null = null;
      let saved: number | null = null;
      let totalInteractions: number | null = null;
      let avgWatchTimeSeconds: number | null = null;
      let watchTimeMinutes: number | null = null;
      let durationSeconds: number | null = null;
      let retentionPercent: number | null = null;
      let remoteThumb: string | null = null;
      let remoteUrl: string | null = null;

      if (t.platform === "youtube" && ytStats[t.videoId]) {
        const s = ytStats[t.videoId];
        views = s.views;
        likes = s.likes;
        comments = s.comments;
        durationSeconds = s.durationSeconds;
        remoteThumb = s.thumbnailUrl;
        remoteUrl = `https://youtu.be/${encodeURIComponent(t.videoId)}`;
      } else if (t.platform === "facebook" && fbStats[t.videoId]) {
        const s = fbStats[t.videoId];
        views = s.views;
        likes = s.likes;
        comments = s.comments;
        shares = s.shares;
        avgWatchTimeSeconds = s.avgWatchTimeSeconds;
        watchTimeMinutes = s.watchTimeMinutes;
        durationSeconds = s.durationSeconds;
        retentionPercent = s.retentionPercent;
        remoteThumb = s.thumbnailUrl;
        remoteUrl = s.permalink;
      } else if (t.platform === "instagram" && igStats[t.videoId]) {
        const s = igStats[t.videoId];
        views = s.views;
        likes = s.likes;
        comments = s.comments;
        shares = s.shares;
        reach = s.reach;
        saved = s.saved;
        totalInteractions = s.totalInteractions;
        avgWatchTimeSeconds = s.avgWatchTimeSeconds;
        watchTimeMinutes = s.watchTimeMinutes;
        remoteThumb = s.thumbnailUrl;
        remoteUrl = s.permalink;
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
        reach,
        saved,
        totalInteractions,
        avgWatchTimeSeconds,
        durationSeconds,
        retentionPercent,
        watchTimeMinutes,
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
    let reachSum = 0;
    let hasReach = false;
    let savedSum = 0;
    let hasSaved = false;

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

    const scoreByChannel = new Map<string, { views: number; engagement: number }>();

    for (const v of videoItems) {
      totalViews += v.views;
      totalLikes += v.likes;
      totalComments += v.comments;
      totalShares += v.shares;
      if (typeof v.reach === "number") {
        reachSum += v.reach;
        hasReach = true;
      }
      if (typeof v.saved === "number") {
        savedSum += v.saved;
        hasSaved = true;
      }

      const engagement = v.likes + v.comments + v.shares;
      viewsByPlatform[v.platform] += v.views;
      scoreByPlatform[v.platform] += v.views * 1000 + engagement + 1;

      const ch = scoreByChannel.get(v.channelName) ?? { views: 0, engagement: 0 };
      ch.views += v.views;
      ch.engagement += engagement;
      scoreByChannel.set(v.channelName, ch);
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
      scoreByChannel.size > 0
        ? Array.from(scoreByChannel.entries()).sort((a, b) => {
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
      ...ytChRes.warnings,
      ...fbChRes.warnings,
      ...igChRes.warnings,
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
      totalReach: hasReach ? reachSum : null,
      totalSaved: hasSaved ? savedSum : null,
      averageEngagementRate,
      topPlatform,
      topChannel,
      viewsTrendPercentage,
      engagementTrendPercentage,
      engagementRateTrendPercentage,
      dailyTimeline: timeline,
      platformShares,
      channelInsights,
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
