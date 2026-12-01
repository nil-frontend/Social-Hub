"use client";

import React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Calendar,
  Tv,
  Share2,
  Instagram,
  StopCircle,
} from "lucide-react";
import type { ChannelUploadProgress } from "@/lib/youtube/dispatcher";

export interface BatchItemDispatchStatus {
  itemId: string;
  title: string;
  scheduledAt: string;
  status: "queued" | "uploading" | "done" | "partial" | "failed" | "skipped";
  channelMap: Record<string, ChannelUploadProgress>;
  error?: string;
}

interface BatchDispatchModalProps {
  isOpen: boolean;
  itemsStatus: BatchItemDispatchStatus[];
  currentIndex: number;
  isFinished: boolean;
  isStopping: boolean;
  onStopRemaining: () => void;
  onClose: () => void;
}

export const BatchDispatchModal: React.FC<BatchDispatchModalProps> = ({
  isOpen,
  itemsStatus,
  currentIndex,
  isFinished,
  isStopping,
  onStopRemaining,
  onClose,
}) => {
  if (!isOpen || itemsStatus.length === 0) return null;

  const totalCount = itemsStatus.length;
  const completedCount = itemsStatus.filter(
    (s) => s.status === "done" || s.status === "partial" || s.status === "failed" || s.status === "skipped"
  ).length;
  const successCount = itemsStatus.filter(
    (s) => s.status === "done" || s.status === "partial"
  ).length;
  const overallPct = Math.round((completedCount / totalCount) * 100);

  const activeItem =
    itemsStatus.find((i) => i.status === "uploading") ||
    itemsStatus[Math.min(currentIndex, totalCount - 1)];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-xl rounded-[6px] border border-[#e5e7eb] shadow-[0_24px_60px_rgba(17,24,39,0.2)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#e5e7eb] flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-[#111827]">
              {isFinished ? "Batch Scheduling Complete" : "Uploading & Scheduling Batch Queue"}
            </h3>
            <p className="text-[12px] text-[#6b7280] mt-0.5 tabular-nums">
              {isFinished
                ? `${successCount} of ${totalCount} video${totalCount !== 1 ? "s" : ""} scheduled successfully.`
                : `Processing video ${Math.min(currentIndex + 1, totalCount)} of ${totalCount} — keep this tab open until finished.`}
            </p>
          </div>
          <span className="px-2 py-1 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[12px] font-semibold text-[#111827] tabular-nums">
            {completedCount}/{totalCount}
          </span>
        </div>

        {/* Overall Progress Bar */}
        <div className="h-[3px] w-full bg-[#f3f4f6]">
          <div
            className="h-full bg-[#111827] transition-[width] duration-300 ease-out"
            style={{ width: `${overallPct}%` }}
          />
        </div>

        {/* Active Video Per-Channel Progress */}
        {!isFinished && activeItem && (
          <div className="px-5 py-3.5 bg-[#f9fafb] border-b border-[#e5e7eb] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-[#111827] truncate">
                Current: {activeItem.title}
              </p>
              <span className="text-[11px] text-[#6b7280] shrink-0 tabular-nums">
                {new Date(activeItem.scheduledAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
            </div>

            <div className="space-y-1.5">
              {Object.values(activeItem.channelMap).map((ch) => (
                <div
                  key={ch.channelId}
                  className="bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {ch.platform === "instagram" ? (
                      <Instagram className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                    ) : ch.platform === "facebook" ? (
                      <Share2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    ) : (
                      <Tv className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    )}
                    <span className="text-[12px] font-medium text-[#111827] truncate">
                      {ch.channelName}
                    </span>
                    <span className="text-[11px] text-[#6b7280] shrink-0">
                      {ch.platform === "instagram"
                        ? "(Storage → Reel Queue)"
                        : ch.platform === "facebook"
                        ? "(FB Native Schedule)"
                        : "(YT Scheduled Private)"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-[11.5px] tabular-nums">
                    {ch.status === "failed" ? (
                      <span className="text-rose-600 font-medium truncate max-w-[160px]" title={ch.error}>
                        Failed
                      </span>
                    ) : ch.status === "scheduled" || ch.status === "published" ? (
                      <span className="text-emerald-600 font-semibold">Scheduled</span>
                    ) : (
                      <span className="text-[#111827] font-medium">{ch.percentage}%</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Queue Status List */}
        <div className="max-h-[280px] overflow-y-auto divide-y divide-[#f3f4f6]">
          {itemsStatus.map((item, idx) => (
            <div key={item.itemId} className="px-5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[11px] font-mono text-[#6b7280] w-6 shrink-0 tabular-nums">
                  #{idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-[#111827] truncate">
                    {item.title}
                  </p>
                  {item.error && (
                    <p className="text-[11px] text-rose-600 truncate">{item.error}</p>
                  )}
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-1.5 text-[11.5px] font-medium">
                {item.status === "uploading" && (
                  <span className="inline-flex items-center gap-1 text-[#111827]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Uploading</span>
                  </span>
                )}
                {item.status === "queued" && (
                  <span className="text-[#9ca3af]">Waiting</span>
                )}
                {item.status === "done" && (
                  <span className="inline-flex items-center gap-1 text-emerald-600">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Scheduled</span>
                  </span>
                )}
                {item.status === "partial" && (
                  <span className="text-amber-600">Partial</span>
                )}
                {item.status === "failed" && (
                  <span className="inline-flex items-center gap-1 text-rose-600">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Failed</span>
                  </span>
                )}
                {item.status === "skipped" && (
                  <span className="text-[#6b7280]">Stopped</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between gap-2">
          {!isFinished ? (
            <button
              type="button"
              disabled={isStopping}
              onClick={onStopRemaining}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-rose-200 bg-rose-50 text-rose-700 text-[12px] font-medium hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              <span>{isStopping ? "Stopping after current…" : "Stop Remaining"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
            >
              Close
            </button>
          )}

          {isFinished && (
            <Link
              href="/calendar"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937]"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Open Content Calendar</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
