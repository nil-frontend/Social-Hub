"use client";

import React, { useState, useTransition } from "react";
import { MetricSummaryCard } from "@/components/analytics/metric-summary-card";
import { PerformanceChart } from "@/components/analytics/performance-chart";
import { PlatformDistributionChart } from "@/components/analytics/platform-distribution-chart";
import { ContentLeaderboard } from "@/components/analytics/content-leaderboard";
import { ReleaseSlotInsights } from "@/components/analytics/release-slot-insights";
import { getCrossPlatformAnalyticsAction } from "@/app/actions/analytics";
import type { AnalyticsSummary, TimeRangeOption } from "@/types/analytics";
import { Eye, Heart, TrendingUp, Award, Layers } from "lucide-react";

interface AnalyticsViewProps {
  initialSummary: AnalyticsSummary;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ initialSummary }) => {
  const [summary, setSummary] = useState<AnalyticsSummary>(initialSummary);
  const [timeRange, setTimeRange] = useState<TimeRangeOption>("30d");
  const [isPending, startTransition] = useTransition();

  const handleTimeRangeChange = (range: TimeRangeOption) => {
    setTimeRange(range);
    startTransition(async () => {
      const updated = await getCrossPlatformAnalyticsAction(range);
      setSummary(updated);
    });
  };

  return (
    <div className={`space-y-6 ${isPending ? "opacity-75 transition-opacity" : ""}`}>
      {/* 4 Primary KPI Summary Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Views */}
        <MetricSummaryCard
          title="Total Cross-Platform Views"
          value={summary.totalViews}
          subtitle="Across YouTube, Facebook & Instagram"
          trend={summary.viewsTrendPercentage}
          icon={<Eye className="w-4 h-4 text-apple-blue" />}
        />

        {/* Total Engagements */}
        <MetricSummaryCard
          title="Total Audience Engagement"
          value={summary.totalLikes + summary.totalComments + summary.totalShares}
          subtitle={`${summary.totalLikes} likes • ${summary.totalComments} comments`}
          trend={summary.engagementTrendPercentage}
          icon={<Heart className="w-4 h-4 text-rose-500" />}
        />

        {/* Average Engagement Rate */}
        <MetricSummaryCard
          title="Avg Engagement Rate"
          value={`${summary.averageEngagementRate}%`}
          subtitle="Interaction per view ratio"
          trend={3.2}
          icon={<TrendingUp className="w-4 h-4 text-purple-600" />}
        />

        {/* Top Channel Reach */}
        <MetricSummaryCard
          title="Top Performing Channel"
          value={summary.topChannel}
          subtitle={`Primary Network: ${summary.topPlatform.toUpperCase()}`}
          icon={<Award className="w-4 h-4 text-amber-500" />}
        />
      </div>

      {/* Main Interactive SVG Comparison Chart */}
      <PerformanceChart
        timeline={summary.dailyTimeline}
        timeRange={timeRange}
        onTimeRangeChange={handleTimeRangeChange}
      />

      {/* Grid: Platform Distribution & Optimal Release Slots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <PlatformDistributionChart
          shares={summary.platformShares}
          totalViews={summary.totalViews}
        />

        <ReleaseSlotInsights slots={summary.bestReleaseSlots} />
      </div>

      {/* Viral Content Performance Leaderboard */}
      <ContentLeaderboard videos={summary.topVideos} />
    </div>
  );
};
