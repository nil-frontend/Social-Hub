"use client";

import React from "react";
import { AppleCard } from "@/components/ui/apple/card";
import { TrendingUp, TrendingDown } from "lucide-react";

interface MetricSummaryCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  trend?: number; // e.g. +14.2
  trendLabel?: string;
  icon: React.ReactNode;
}

export const MetricSummaryCard: React.FC<MetricSummaryCardProps> = ({
  title,
  value,
  subtitle,
  trend,
  trendLabel = "vs prior period",
  icon,
}) => {
  const isPositive = trend !== undefined && trend >= 0;

  const formattedValue =
    typeof value === "number"
      ? value >= 1_000_000
        ? `${(value / 1_000_000).toFixed(1)}M`
        : value >= 1_000
        ? `${(value / 1_000).toFixed(1)}K`
        : value.toLocaleString()
      : value;

  return (
    <AppleCard
      variant="canvas"
      className="p-5 space-y-3 shadow-apple-soft hover:shadow-apple-card transition-all"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-apple-ink-muted uppercase tracking-wider">
          {title}
        </span>
        <div className="w-8 h-8 rounded-[4px] bg-neutral-50 border border-neutral-200 flex items-center justify-center text-neutral-700">
          {icon}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-baseline gap-2.5">
          <span
            className={`${
              typeof formattedValue === "string" && formattedValue.length > 14
                ? "text-lg sm:text-xl truncate"
                : "text-2xl sm:text-3xl"
            } font-bold tracking-tight text-neutral-900 tabular-nums max-w-full`}
            title={typeof value === "string" ? value : undefined}
          >
            {formattedValue}
          </span>

          {trend !== undefined && (
            <span
              className={`inline-flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded-[4px] tabular-nums ${
                isPositive
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-rose-50 text-rose-700"
              }`}
            >
              {isPositive ? (
                <TrendingUp className="w-3 h-3 stroke-[2.5]" />
              ) : (
                <TrendingDown className="w-3 h-3 stroke-[2.5]" />
              )}
              <span>
                {isPositive ? "+" : ""}
                {trend}%
              </span>
            </span>
          )}
        </div>

        <p className="text-[12px] text-apple-ink-muted leading-tight">
          {subtitle} {trend !== undefined && <span className="opacity-75">• {trendLabel}</span>}
        </p>
      </div>
    </AppleCard>
  );
};
