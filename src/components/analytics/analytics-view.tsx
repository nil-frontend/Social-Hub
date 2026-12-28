"use client";

import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { MetricSummaryCard } from "@/components/analytics/metric-summary-card";
import { PerformanceChart } from "@/components/analytics/performance-chart";
import { PlatformDistributionChart } from "@/components/analytics/platform-distribution-chart";
import { ContentLeaderboard } from "@/components/analytics/content-leaderboard";
import { ChannelInsightsPanel } from "@/components/analytics/channel-insights-panel";
import { ReleaseSlotInsights } from "@/components/analytics/release-slot-insights";
import { AlertBanner } from "@/components/ui/alert-banner";
import { AppleButton } from "@/components/ui/apple/button";
import { getCrossPlatformAnalyticsAction } from "@/app/actions/analytics";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import {
  buildDailyTimeline,
  computeOptimalReleaseSlots,
} from "@/lib/analytics/time-buckets";
import type { AnalyticsSummary, TimeRangeOption } from "@/types/analytics";
import { Eye, Heart, TrendingUp, Award } from "lucide-react";

interface AnalyticsViewProps {
  initialSummary: AnalyticsSummary;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ initialSummary }) => {
  const [summary, setSummary] = useState<AnalyticsSummary>(initialSummary);
  const [timeRange, setTimeRange] = useState<TimeRangeOption>("30d");
  const [clientTz, setClientTz] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const requestIdRef = useRef(0);

  // Align daily buckets and optimal release hours to the viewer's local clock after hydration
  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz !== "UTC") {
        setClientTz(tz);
      }
    } catch {
      // Keep UTC fallback
    }
  }, []);

  const handleTimeRangeChange = (range: TimeRangeOption) => {
    setTimeRange(range);
    const reqId = ++requestIdRef.current;
    startTransition(async () => {
      try {
        const updated = await getCrossPlatformAnalyticsAction(range, clientTz || undefined);
        if (reqId === requestIdRef.current) {
          setSummary(updated);
        }
      } catch (err) {
        if (reqId === requestIdRef.current) {
          toast.error(formatClientActionError(err, "Could not load analytics for this range."));
        }
      }
    });
  };

  const localizedTimeline = useMemo(() => {
    if (!clientTz) return summary.dailyTimeline;
    return buildDailyTimeline(summary.topVideos, timeRange, clientTz);
  }, [clientTz, summary.dailyTimeline, summary.topVideos, timeRange]);

  const localizedSlots = useMemo(() => {
    if (!clientTz) {
      return {
        slots: summary.bestReleaseSlots,
        derivedFromData: summary.slotsDerivedFromData,
      };
    }
    return computeOptimalReleaseSlots(summary.topVideos, clientTz);
  }, [clientTz, summary.bestReleaseSlots, summary.slotsDerivedFromData, summary.topVideos]);

  const engagementSubtitle = `${summary.totalLikes.toLocaleString()} likes • ${summary.totalComments.toLocaleString()} comments${
    summary.totalShares > 0 ? ` • ${summary.totalShares.toLocaleString()} shares` : ""
  }${summary.totalSaved ? ` • ${summary.totalSaved.toLocaleString()} saves` : ""}`;

  const viewsSubtitle =
    typeof summary.totalReach === "number"
      ? `Tracked video reach: ${summary.totalReach.toLocaleString()}`
      : "Across YouTube, Facebook & Instagram";

  const topPlatformLabel = summary.topPlatform
    ? `Primary Network: ${summary.topPlatform.toUpperCase()}`
    : "Publish across connected channels";

  return (
    <div className={`space-y-6 ${isPending ? "opacity-75 transition-opacity" : ""}`}>
      {summary.syncWarnings && summary.syncWarnings.length > 0 && (
        <AlertBanner
          variant="warning"
          title="Some platform insights require attention"
          action={
            <Link href="/channels">
              <AppleButton size="sm" variant="secondary">
                Check Channels
              </AppleButton>
            </Link>
          }
        >
          <ul className="list-disc pl-4 space-y-1 text-xs">
            {summary.syncWarnings.map((warn, idx) => (
              <li key={idx}>{warn}</li>
            ))}
          </ul>
        </AlertBanner>
      )}

      {/* 4 Primary KPI Summary Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Views */}
        <MetricSummaryCard
          title="Total Cross-Platform Views"
          value={summary.totalViews}
          subtitle={viewsSubtitle}
          trend={summary.viewsTrendPercentage}
          icon={<Eye className="w-4 h-4 text-apple-blue" />}
        />

        {/* Total Engagements */}
        <MetricSummaryCard
          title="Total Audience Engagement"
          value={summary.totalLikes + summary.totalComments + summary.totalShares}
          subtitle={engagementSubtitle}
          trend={summary.engagementTrendPercentage}
          icon={<Heart className="w-4 h-4 text-rose-500" />}
        />

        {/* Average Engagement Rate */}
        <MetricSummaryCard
          title="Avg Engagement Rate"
          value={`${summary.averageEngagementRate}%`}
          subtitle="Interaction per view ratio"
          trend={summary.engagementRateTrendPercentage}
          icon={<TrendingUp className="w-4 h-4 text-purple-600" />}
        />

        {/* Top Channel Reach */}
        <MetricSummaryCard
          title="Top Performing Channel"
          value={summary.topChannel}
          subtitle={topPlatformLabel}
          icon={<Award className="w-4 h-4 text-amber-500" />}
        />
      </div>

      {/* Main Interactive SVG Comparison Chart */}
      <PerformanceChart
        timeline={localizedTimeline}
        timeRange={timeRange}
        onTimeRangeChange={handleTimeRangeChange}
      />

      {/* Grid: Platform Distribution & Optimal Release Slots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <PlatformDistributionChart
          shares={summary.platformShares}
          totalViews={summary.totalViews}
        />

        <ReleaseSlotInsights
          slots={localizedSlots.slots}
          derivedFromData={localizedSlots.derivedFromData}
        />
      </div>

      {/* Channel-Level Insights (Real API Counters + Honest Limitations) */}
      {summary.channelInsights && summary.channelInsights.length > 0 && (
        <ChannelInsightsPanel channels={summary.channelInsights} />
      )}

      {/* Viral Content Performance Leaderboard */}
      <ContentLeaderboard videos={summary.topVideos} />
    </div>
  );
};
