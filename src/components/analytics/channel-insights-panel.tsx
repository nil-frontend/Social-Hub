"use client";

import React, { useState } from "react";
import { AppleCard } from "@/components/ui/apple/card";
import { PlatformIcon } from "@/components/ui/platform-icon";
import type { ChannelInsightsItem } from "@/types/analytics";
import {
  Users,
  Eye,
  Radio,
  Activity,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

const INITIAL_VISIBLE_CHANNELS = 2;

interface ChannelInsightsPanelProps {
  channels: ChannelInsightsItem[];
}

function formatNum(val: number | null): string {
  if (val === null || val === undefined) return "—";
  return val.toLocaleString();
}

export const ChannelInsightsPanel: React.FC<ChannelInsightsPanelProps> = ({
  channels,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (!channels || channels.length === 0) return null;

  const hasMore = channels.length > INITIAL_VISIBLE_CHANNELS;
  const visibleChannels =
    expanded || !hasMore ? channels : channels.slice(0, INITIAL_VISIBLE_CHANNELS);
  const hiddenCount = channels.length - INITIAL_VISIBLE_CHANNELS;

  return (
    <AppleCard variant="canvas" className="p-6 space-y-4 shadow-apple-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-apple-ink flex items-center gap-2">
            <Radio className="w-4 h-4 text-neutral-700" />
            <span>Channel-Level Insights</span>
            <span className="text-[11px] font-mono font-normal text-[#6b7280] tabular-nums">
              ({visibleChannels.length}/{channels.length})
            </span>
          </h3>
          <p className="text-xs text-apple-ink-muted">
            Live platform API counters per connected channel. Missing metrics reflect API scope or platform limits (no estimates shown).
          </p>
        </div>

        {hasMore && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#e5e7eb] bg-white hover:bg-[#f9fafb] text-[11px] font-semibold text-[#111827] transition-colors shrink-0"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Collapse</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expand all ({channels.length})</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {visibleChannels.map((ch) => {
          const statusStyle =
            ch.insightsStatus === "full"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : ch.insightsStatus === "partial"
              ? "bg-amber-50 text-amber-700 border-amber-200"
              : "bg-neutral-100 text-neutral-600 border-neutral-200";
          const statusLabel =
            ch.insightsStatus === "full"
              ? "Full Insights"
              : ch.insightsStatus === "partial"
              ? "Partial (Scope Limit)"
              : "Limited";

          return (
            <div
              key={ch.socialAccountId}
              className="p-4 rounded-[6px] border border-[#e5e7eb] bg-white space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlatformIcon
                    platform={ch.platform}
                    variant="brand"
                    className="w-4 h-4 shrink-0"
                  />
                  <div className="min-w-0">
                    <h4 className="text-[13px] font-semibold text-[#111827] truncate">
                      {ch.channelName}
                    </h4>
                    <p className="text-[11px] text-[#6b7280] truncate">
                      {ch.handleOrUrl || ch.platform.toUpperCase()} &bull; {ch.periodDays}d window
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-[4px] border shrink-0 ${statusStyle}`}
                >
                  {statusLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                  <span className="text-[10px] font-sans text-[#6b7280] flex items-center gap-1">
                    <Users className="w-3 h-3" /> Followers / Subs
                  </span>
                  <span className="text-[#111827] font-semibold">
                    {formatNum(ch.followers)}
                  </span>
                </div>

                <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                  <span className="text-[10px] font-sans text-[#6b7280] flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    {ch.periodViews !== null ? `${ch.periodDays}d Views` : "Lifetime Views"}
                  </span>
                  <span className="text-[#111827] font-semibold">
                    {formatNum(ch.periodViews ?? ch.lifetimeViews)}
                  </span>
                </div>

                <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                  <span className="text-[10px] font-sans text-[#6b7280] flex items-center gap-1">
                    <Radio className="w-3 h-3" /> Reach ({ch.periodDays}d)
                  </span>
                  <span className="text-[#111827] font-semibold">
                    {formatNum(ch.periodReach)}
                  </span>
                </div>

                {(ch.periodInteractions !== null || ch.periodAccountsEngaged !== null) && (
                  <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                    <span className="text-[10px] font-sans text-[#6b7280] flex items-center gap-1">
                      <Activity className="w-3 h-3" /> Interactions
                    </span>
                    <span className="text-[#111827] font-semibold">
                      {formatNum(ch.periodInteractions)}
                    </span>
                  </div>
                )}

                {ch.periodAvgRetentionPercent !== null && (
                  <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                    <span className="text-[10px] font-sans text-[#6b7280] flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Avg Retention
                    </span>
                    <span className="text-[#111827] font-semibold">
                      {ch.periodAvgRetentionPercent}%
                    </span>
                  </div>
                )}

                {ch.periodSubscribersGained !== null && (
                  <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                    <span className="block text-[10px] font-sans text-[#6b7280]">
                      Net Subs ({ch.periodDays}d)
                    </span>
                    <span className="text-[#111827] font-semibold">
                      {ch.periodSubscribersGained - (ch.periodSubscribersLost ?? 0) >= 0
                        ? "+"
                        : ""}
                      {(ch.periodSubscribersGained - (ch.periodSubscribersLost ?? 0)).toLocaleString()}
                    </span>
                  </div>
                )}

                {ch.videoCount !== null && (
                  <div className="p-2 rounded-[4px] bg-[#fafafa] border border-[#f3f4f6]">
                    <span className="block text-[10px] font-sans text-[#6b7280]">
                      Total Posts
                    </span>
                    <span className="text-[#111827] font-semibold">
                      {formatNum(ch.videoCount)}
                    </span>
                  </div>
                )}
              </div>

              {ch.limitations.length > 0 && (
                <div className="pt-2 border-t border-[#f3f4f6] space-y-1">
                  {ch.limitations.map((note, idx) => (
                    <p
                      key={idx}
                      className="text-[10.5px] text-[#6b7280] flex items-start gap-1.5 leading-snug"
                    >
                      <AlertCircle className="w-3 h-3 shrink-0 mt-0.5 text-amber-500" />
                      <span>{note}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hasMore && (
        <div className="pt-2 border-t border-[#f3f4f6] flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-[6px] border border-[#e5e7eb] bg-[#fafafa] hover:bg-[#f3f4f6] text-[11px] font-semibold text-[#111827] transition-colors"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show less</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show all {channels.length} channels (+{hiddenCount} more)</span>
              </>
            )}
          </button>
        </div>
      )}
    </AppleCard>
  );
};
