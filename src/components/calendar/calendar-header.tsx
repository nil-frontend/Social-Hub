"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AppleButton } from "@/components/ui/apple/button";
import { PlatformIcon } from "@/components/ui/platform-icon";
import type { CalendarViewMode } from "@/types/calendar";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Plus,
  Layers,
} from "lucide-react";

interface CalendarHeaderProps {
  currentDate: Date;
  onNavigatePrev: () => void;
  onNavigateNext: () => void;
  onNavigateToday: () => void;
  viewMode: CalendarViewMode;
  onViewModeChange: (mode: CalendarViewMode) => void;
  platformFilter: "all" | "youtube" | "facebook" | "instagram";
  onPlatformFilterChange: (p: "all" | "youtube" | "facebook" | "instagram") => void;
  counts: {
    all: number;
    youtube: number;
    facebook: number;
    instagram: number;
  };
  emptyTargetQueueCount?: number;
  onClearTargetQueue?: () => void;
  isClearingTargetQueue?: boolean;
}

export const CalendarHeader: React.FC<CalendarHeaderProps> = ({
  currentDate,
  onNavigatePrev,
  onNavigateNext,
  onNavigateToday,
  viewMode,
  onViewModeChange,
  platformFilter,
  onPlatformFilterChange,
  counts,
  emptyTargetQueueCount = 0,
  onClearTargetQueue,
  isClearingTargetQueue = false,
}) => {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const formatDateLabel = () => {
    if (!isMounted) return "...";
    if (viewMode === "day") {
      return currentDate.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    }
    if (viewMode === "week") {
      const start = new Date(currentDate);
      const end = new Date(currentDate);
      end.setDate(start.getDate() + 6);

      const sameYear = start.getFullYear() === end.getFullYear();
      const sameMonth = sameYear && start.getMonth() === end.getMonth();

      if (sameMonth) {
        const month = start.toLocaleDateString("en-US", { month: "short" });
        return `${month} ${start.getDate()} – ${end.getDate()}, ${start.getFullYear()}`;
      }
      if (sameYear) {
        const s = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const e = end.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return `${s} – ${e}, ${end.getFullYear()}`;
      }
      const s = start.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      const e = end.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      return `${s} – ${e}`;
    }
    return currentDate.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  };

  const monthName = formatDateLabel();

  return (
    <div className="space-y-4">
      {/* Top Bar: Title, Date Nav, and Action */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[17px] font-semibold tracking-tight text-neutral-900">
              Content Calendar
            </h1>
            <span className="text-xs bg-neutral-100 text-neutral-600 border border-neutral-200 px-2 py-0.5 rounded-[4px] font-medium tabular-nums">
              {counts.all} Scheduled Drop{counts.all !== 1 ? "s" : ""}
            </span>
          </div>
          <p className="text-[14px] text-apple-ink-muted">
            Plan, inspect, and reschedule cross-platform video distributions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {emptyTargetQueueCount > 0 && onClearTargetQueue && (
              <AppleButton
                size="sm"
                variant="secondary"
                onClick={onClearTargetQueue}
                isLoading={isClearingTargetQueue}
                loadingText="Clearing..."
                disabled={isClearingTargetQueue}
              >
              <span>Clear {emptyTargetQueueCount} Empty Drafts</span>
            </AppleButton>
          )}
          {/* Quick Schedule Drop Link */}
          <Link href="/upload" prefetch={true}>
            <AppleButton size="sm" variant="primary" className="shadow-apple-soft">
              <Plus className="w-3.5 h-3.5 mr-1" />
              <span>Schedule Drop</span>
            </AppleButton>
          </Link>
        </div>
      </div>

      {/* Control Bar: Month Navigation, Segmented View Mode, and Platform Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 p-2.5 rounded-2xl bg-apple-canvas border border-apple-hairline shadow-2xs">
        {/* Navigation & Month Title */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center bg-apple-parchment rounded-xl p-0.5 border border-apple-hairline shrink-0">
            <button
              type="button"
              onClick={onNavigatePrev}
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg hover:bg-apple-canvas text-apple-ink-muted hover:text-apple-ink transition-colors cursor-pointer"
              title="Previous"
              aria-label="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNavigateToday}
              className="px-2.5 h-8 sm:h-7 text-xs font-medium rounded-lg hover:bg-apple-canvas text-apple-ink transition-colors cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={onNavigateNext}
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg hover:bg-apple-canvas text-apple-ink-muted hover:text-apple-ink transition-colors cursor-pointer"
              title="Next"
              aria-label="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h2 className="text-[14px] sm:text-[15px] font-semibold text-apple-ink tracking-tight pl-1 truncate">
            {monthName}
          </h2>
        </div>

        {/* Filters and View Switcher */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-between lg:justify-end">
          {/* Platform Filters */}
          <div className="flex items-center bg-apple-parchment p-0.5 rounded-xl border border-apple-hairline text-xs font-medium max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => onPlatformFilterChange("all")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                platformFilter === "all"
                  ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>All ({counts.all})</span>
            </button>

            <button
              type="button"
              onClick={() => onPlatformFilterChange("youtube")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                platformFilter === "youtube"
                  ? "bg-apple-canvas text-red-600 shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              <PlatformIcon platform="youtube" variant="brand" className="w-3.5 h-3.5" />
              <span>YouTube ({counts.youtube})</span>
            </button>

            <button
              type="button"
              onClick={() => onPlatformFilterChange("facebook")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                platformFilter === "facebook"
                  ? "bg-apple-canvas text-blue-600 shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />
              <span>Facebook ({counts.facebook})</span>
            </button>

            <button
              type="button"
              onClick={() => onPlatformFilterChange("instagram")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                platformFilter === "instagram"
                  ? "bg-apple-canvas text-pink-600 shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              <PlatformIcon platform="instagram" variant="brand" className="w-3.5 h-3.5" />
              <span>Instagram ({counts.instagram})</span>
            </button>
          </div>

          {/* View Mode Switcher */}
          <div className="flex items-center bg-apple-parchment p-0.5 rounded-xl border border-apple-hairline text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => onViewModeChange("month")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all cursor-pointer ${
                viewMode === "month"
                  ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("week")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all cursor-pointer ${
                viewMode === "week"
                  ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("day")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all cursor-pointer ${
                viewMode === "day"
                  ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              Day
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
