import type { Platform } from "@/types/database";

export interface VideoAnalyticsItem {
  id: string; // Task or unique ID
  videoId: string;
  title: string;
  platform: Platform;
  channelName: string;
  channelAvatarUrl: string | null;
  thumbnailUrl: string | null;
  publishedAt: string; // ISO 8601
  views: number;
  likes: number;
  comments: number;
  shares: number;
  /** Real watch time in minutes when returned by the platform API; null if unavailable. */
  watchTimeMinutes: number | null;
  /** Unique accounts reached (IG Reels `reach`); null when unsupported/unavailable. */
  reach?: number | null;
  /** Total saves (IG Reels `saved`); null when unsupported/unavailable. */
  saved?: number | null;
  /** Aggregate interactions (IG Reels `total_interactions`); null when unavailable. */
  totalInteractions?: number | null;
  /** Average watch time in seconds (IG/FB Insights converted from ms); null when unavailable. */
  avgWatchTimeSeconds?: number | null;
  /** Real video duration in seconds (YT contentDetails or FB length); null when unavailable. */
  durationSeconds?: number | null;
  /** Derived avgWatchTimeSeconds / durationSeconds * 100 ONLY when both real fields exist. */
  retentionPercent?: number | null;
  platformUrl: string | null;
}

export interface ChannelInsightsItem {
  socialAccountId: string;
  platform: Platform;
  channelName: string;
  channelAvatarUrl: string | null;
  handleOrUrl: string | null;
  followers: number | null;
  follows: number | null;
  videoCount: number | null;
  lifetimeViews: number | null;
  periodDays: number;
  periodViews: number | null;
  periodReach: number | null;
  periodAccountsEngaged: number | null;
  periodInteractions: number | null;
  periodWatchTimeMinutes: number | null;
  periodAvgViewDurationSeconds: number | null;
  periodAvgRetentionPercent: number | null;
  periodSubscribersGained: number | null;
  periodSubscribersLost: number | null;
  insightsStatus: "full" | "partial" | "limited";
  limitations: string[];
}

export interface TimelinePoint {
  date: string; // Formatted date e.g. "Nov 24"
  rawDate: string; // YYYY-MM-DD for sorting/keying
  youtube: number;
  facebook: number;
  instagram: number;
  total: number;
}

export interface PlatformShare {
  platform: Platform;
  views: number;
  percentage: number;
}

export interface ReleaseSlot {
  day: string; // e.g. "Tuesday"
  timeSlot: string; // e.g. "6:00 PM - 8:30 PM"
  score: number; // 0 - 100 efficiency score
  recommended: boolean;
  isEstimated?: boolean;
}

export interface AnalyticsSummary {
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  /** Sum of real reach across videos that reported reach; null if none reported it. */
  totalReach?: number | null;
  /** Sum of real saves across videos that reported saved; null if none reported it. */
  totalSaved?: number | null;
  averageEngagementRate: number; // Percentage e.g. 8.4%
  topPlatform: Platform | null;
  topChannel: string;
  viewsTrendPercentage?: number;
  engagementTrendPercentage?: number;
  engagementRateTrendPercentage?: number;
  dailyTimeline: TimelinePoint[];
  platformShares: PlatformShare[];
  channelInsights?: ChannelInsightsItem[];
  topVideos: VideoAnalyticsItem[];
  bestReleaseSlots: ReleaseSlot[];
  slotsDerivedFromData?: boolean;
  syncWarnings?: string[];
  insightsLimitedPlatforms?: Platform[];
}

export type TimeRangeOption = "7d" | "30d" | "90d" | "all";
