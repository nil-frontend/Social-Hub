"use client";

import React from "react";
import type { PlatformShare } from "@/types/analytics";
import { AppleCard } from "@/components/ui/apple/card";
import { PlatformIcon } from "@/components/ui/platform-icon";

interface PlatformDistributionProps {
  shares: PlatformShare[];
  totalViews: number;
}

export const PlatformDistributionChart: React.FC<PlatformDistributionProps> = ({
  shares,
  totalViews,
}) => {
  const ytShare = shares.find((s) => s.platform === "youtube")?.percentage || 0;
  const fbShare = shares.find((s) => s.platform === "facebook")?.percentage || 0;
  const igShare = shares.find((s) => s.platform === "instagram")?.percentage || 0;

  const ytViews = shares.find((s) => s.platform === "youtube")?.views || 0;
  const fbViews = shares.find((s) => s.platform === "facebook")?.views || 0;
  const igViews = shares.find((s) => s.platform === "instagram")?.views || 0;

  return (
    <AppleCard variant="canvas" className="p-4 sm:p-6 space-y-4 shadow-apple-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-apple-ink">
            Audience Distribution by Platform
          </h3>
          <p className="text-xs text-apple-ink-muted">
            Share of total cross-platform audience reach.
          </p>
        </div>
        <span className="text-xs font-mono font-medium text-apple-ink-muted">
          {totalViews.toLocaleString()} total views
        </span>
      </div>

      {/* Proportional Stacked Bar */}
      <div className="h-2.5 w-full rounded-[2px] overflow-hidden flex bg-neutral-100 border border-neutral-200">
        <div
          style={{ width: `${totalViews > 0 ? ytShare : 33.3}%` }}
          className="bg-red-500 transition-all duration-500"
          title={`YouTube: ${ytShare}%`}
        />
        <div
          style={{ width: `${totalViews > 0 ? fbShare : 33.3}%` }}
          className="bg-blue-500 transition-all duration-500"
          title={`Facebook: ${fbShare}%`}
        />
        <div
          style={{ width: `${totalViews > 0 ? igShare : 33.4}%` }}
          className="bg-pink-500 transition-all duration-500"
          title={`Instagram: ${igShare}%`}
        />
      </div>

      {/* Platform Breakdown Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        {/* YouTube */}
        <div className="p-3 rounded-xl bg-red-50/50 border border-red-200/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-red-900 font-semibold">
            <span className="flex items-center gap-1.5">
              <PlatformIcon platform="youtube" variant="brand" className="w-3.5 h-3.5" />
              <span>YouTube</span>
            </span>
            <span>{ytShare}%</span>
          </div>
          <p className="text-lg font-bold text-apple-ink">
            {ytViews.toLocaleString()} <span className="text-xs font-normal text-apple-ink-muted">views</span>
          </p>
        </div>

        {/* Facebook */}
        <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-200/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-blue-900 font-semibold">
            <span className="flex items-center gap-1.5">
              <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />
              <span>Facebook</span>
            </span>
            <span>{fbShare}%</span>
          </div>
          <p className="text-lg font-bold text-apple-ink">
            {fbViews.toLocaleString()} <span className="text-xs font-normal text-apple-ink-muted">views</span>
          </p>
        </div>

        {/* Instagram */}
        <div className="p-3 rounded-xl bg-pink-50/50 border border-pink-200/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-pink-900 font-semibold">
            <span className="flex items-center gap-1.5">
              <PlatformIcon platform="instagram" variant="brand" className="w-3.5 h-3.5" />
              <span>Instagram</span>
            </span>
            <span>{igShare}%</span>
          </div>
          <p className="text-lg font-bold text-apple-ink">
            {igViews.toLocaleString()} <span className="text-xs font-normal text-apple-ink-muted">views</span>
          </p>
        </div>
      </div>
    </AppleCard>
  );
};
