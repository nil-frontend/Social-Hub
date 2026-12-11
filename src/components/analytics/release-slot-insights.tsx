"use client";

import React from "react";
import Link from "next/link";
import type { ReleaseSlot } from "@/types/analytics";
import { AppleCard } from "@/components/ui/apple/card";
import { Sparkles, Calendar, Clock, ArrowRight, Zap } from "lucide-react";

interface ReleaseSlotInsightsProps {
  slots: ReleaseSlot[];
  derivedFromData?: boolean;
}

export const ReleaseSlotInsights: React.FC<ReleaseSlotInsightsProps> = ({
  slots,
  derivedFromData = false,
}) => {
  return (
    <AppleCard variant="canvas" className="p-4 sm:p-6 space-y-4 shadow-apple-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 border border-purple-200/60 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-apple-ink">
              Optimal Audience Drop Windows
            </h3>
            <p className="text-xs text-apple-ink-muted">
              {derivedFromData
                ? "Ranked from your highest-performing published release windows."
                : "Starter creator benchmarks (auto-calibrates after 3+ videos with activity)."}
            </p>
          </div>
        </div>

        <Link
          href="/upload"
          className="text-xs text-apple-blue font-semibold hover:underline flex items-center gap-1 shrink-0"
        >
          <span>Schedule Drop</span>
          <ArrowRight className="w-3 h-3" />
        </Link>
      </div>

      <div
        className={`grid grid-cols-1 ${
          slots.length === 1
            ? "sm:grid-cols-1"
            : slots.length === 2
            ? "sm:grid-cols-2"
            : "sm:grid-cols-3"
        } gap-3 pt-1`}
      >
        {slots.map((slot, idx) => (
          <div
            key={idx}
            className={`p-3.5 rounded-xl border flex flex-col justify-between space-y-3 transition-all ${
              slot.recommended
                ? "bg-purple-50/60 border-purple-200/70 shadow-2xs"
                : "bg-apple-parchment/40 border-apple-hairline"
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-apple-ink flex items-center gap-1.5">
                  <Calendar className="w-3 h-3 text-apple-ink-muted" />
                  <span>{slot.day}</span>
                </span>
                {slot.recommended && (
                  <span className="text-[10px] uppercase font-bold text-purple-700 bg-purple-100/80 px-1.5 py-0.5 rounded-[4px] flex items-center gap-1">
                    <Zap className="w-2.5 h-2.5 fill-purple-700" />
                    <span>Peak Slot</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-apple-ink-muted flex items-center gap-1 font-mono">
                <Clock className="w-3 h-3 text-apple-ink-muted" />
                <span>{slot.timeSlot}</span>
              </p>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-apple-hairline/60 text-[11px]">
              <span className="text-apple-ink-muted">Engagement Index:</span>
              <span className="font-bold text-apple-ink">{slot.score}/100</span>
            </div>
          </div>
        ))}
      </div>
    </AppleCard>
  );
};
