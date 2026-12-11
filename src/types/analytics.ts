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
  watchTimeMinutes: number;
  platformUrl: string | null;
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
  averageEngagementRate: number; // Percentage e.g. 8.4%
  topPlatform: Platform | null;
  topChannel: string;
  viewsTrendPercentage?: number;
  engagementTrendPercentage?: number;
  engagementRateTrendPercentage?: number;
  dailyTimeline: TimelinePoint[];
  platformShares: PlatformShare[];
  topVideos: VideoAnalyticsItem[];
  bestReleaseSlots: ReleaseSlot[];
  slotsDerivedFromData?: boolean;
  syncWarnings?: string[];
  insightsLimitedPlatforms?: Platform[];
}

export type TimeRangeOption = "7d" | "30d" | "90d" | "all";
