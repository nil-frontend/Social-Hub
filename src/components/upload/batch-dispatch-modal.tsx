"use client";

import React, { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  Loader2,
  Calendar,
  StopCircle,
  Minimize2,
  Maximize2,
  ChevronDown,
  ChevronUp,
  FileVideo,
  X,
  Copy,
  Check,
  Bug,
} from "lucide-react";
import { PlatformIcon } from "@/components/ui/platform-icon";
import {
  buildErrorDiagnosticReport,
  buildFeedbackErrorUrl,
  getUploadErrorHint,
} from "@/lib/utils/error-hints";
import type { ChannelUploadProgress } from "@/lib/youtube/dispatcher";

export interface BatchItemDispatchStatus {
  itemId: string;
  title: string;
  scheduledAt: string;
  status: "queued" | "uploading" | "done" | "partial" | "failed" | "skipped";
  channelMap: Record<string, ChannelUploadProgress>;
  error?: string;
}

export type BatchDisplayMode = "hidden" | "modal" | "dock" | "collapsed";

interface BatchDispatchModalProps {
  displayMode: BatchDisplayMode;
  itemsStatus: BatchItemDispatchStatus[];
  currentIndex: number;
  isFinished: boolean;
  isStopping: boolean;
  onMinimize: () => void;
  onExpand: () => void;
  onToggleCollapse: () => void;
  onStopRemaining: () => void;
  onClose: () => void;
}

function getActiveItemAveragePct(item?: BatchItemDispatchStatus): number {
  if (!item || item.status !== "uploading") return 0;
  const channels = Object.values(item.channelMap);
  if (channels.length === 0) return 0;
  const sum = channels.reduce((acc, ch) => {
    if (ch.status === "scheduled" || ch.status === "published" || ch.status === "failed") {
      return acc + 100;
    }
    return acc + (ch.percentage || 0);
  }, 0);
  return Math.round(sum / channels.length);
}

function renderItemStatusBadge(item: BatchItemDispatchStatus, compact = false) {
  if (item.status === "uploading") {
    const pct = getActiveItemAveragePct(item);
    return (
      <span className="inline-flex items-center gap-1 text-[#111827] tabular-nums">
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span>{compact ? `${pct}%` : `Uploading (${pct}%)`}</span>
      </span>
    );
  }
  if (item.status === "queued") {
    return (
      <span className="inline-flex items-center gap-1 text-amber-600">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? "Queued" : "Waiting"}</span>
      </span>
    );
  }
  if (item.status === "done") {
    const hasScheduled = Object.values(item.channelMap).some(
      (c) => c.status === "scheduled"
    );
    return hasScheduled ? (
      <span className="inline-flex items-center gap-1 text-amber-600">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        {!compact && <span>Scheduled</span>}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-emerald-600">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        {!compact && <span>Uploaded</span>}
      </span>
    );
  }
  if (item.status === "partial") {
    return (
      <span className="inline-flex items-center gap-1 text-amber-600 font-medium">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Partial</span>
      </span>
    );
  }
  if (item.status === "failed") {
    return (
      <span
        className="inline-flex items-center gap-1 text-rose-600"
        title={item.error || "Failed"}
      >
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        {!compact && <span>Failed</span>}
      </span>
    );
  }
  return <span className="text-[#6b7280]">Stopped</span>;
}

export const BatchDispatchModal: React.FC<BatchDispatchModalProps> = ({
  displayMode,
  itemsStatus,
  currentIndex,
  isFinished,
  isStopping,
  onMinimize,
  onExpand,
  onToggleCollapse,
  onStopRemaining,
  onClose,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (displayMode === "hidden" || itemsStatus.length === 0) return null;

  const handleCopyBatchError = async (item: BatchItemDispatchStatus) => {
    const failedChannel = Object.values(item.channelMap).find((c) => c.status === "failed");
    const report = buildErrorDiagnosticReport({
      platform: failedChannel?.platform || "batch",
      channelName: failedChannel?.channelName || "Batch Queue",
      videoTitle: item.title,
      error: item.error || failedChannel?.error || "Unknown batch error",
      errorCode: failedChannel?.errorCode,
      errorStage: failedChannel?.errorStage,
    });

    try {
      await navigator.clipboard.writeText(report);
      setCopiedId(item.itemId);
      toast.success("Batch error report copied.");
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error("Could not copy error details.");
    }
  };

  const totalCount = itemsStatus.length;
  const completedCount = itemsStatus.filter(
    (s) =>
      s.status === "done" ||
      s.status === "partial" ||
      s.status === "failed" ||
      s.status === "skipped"
  ).length;
  const successCount = itemsStatus.filter(
    (s) => s.status === "done" || s.status === "partial"
  ).length;

  const activeItem =
    itemsStatus.find((i) => i.status === "uploading") ||
    itemsStatus[Math.min(currentIndex, totalCount - 1)];

  const activePct = getActiveItemAveragePct(activeItem);
  const overallPct = Math.min(
    100,
    Math.round(((completedCount + (isFinished ? 0 : activePct / 100)) / totalCount) * 100)
  );

  // Google Drive-style bottom-right floating dock ("dock" or "collapsed")
  if (displayMode === "dock" || displayMode === "collapsed") {
    const isCollapsed = displayMode === "collapsed";

    return (
      <div
        className="fixed bottom-4 right-4 left-4 sm:left-auto z-[85] sm:w-[360px] bg-white rounded-[6px] border border-[#e5e7eb] shadow-[0_14px_40px_rgba(17,24,39,0.16)] overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150"
        role="region"
        aria-label="Batch upload progress dock"
      >
        {/* Dark Monochrome Dock Header (Google Drive-inspired) */}
        <div className="bg-[#111827] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isFinished ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 text-white/80 animate-spin shrink-0" />
            )}
            <span className="text-[12.5px] font-semibold truncate tabular-nums">
              {isFinished
                ? `${successCount} of ${totalCount} upload${totalCount !== 1 ? "s" : ""} complete`
                : `Uploading ${Math.min(currentIndex + 1, totalCount)} of ${totalCount} • ${overallPct}%`}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isCollapsed ? "Show queue list" : "Collapse queue list"}
              aria-label={isCollapsed ? "Show queue list" : "Collapse queue list"}
              className="p-2 sm:p-1 rounded-[4px] text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onExpand}
              title="Expand detailed view"
              aria-label="Expand detailed view"
              className="p-2 sm:p-1 rounded-[4px] text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {isFinished && (
              <button
                type="button"
                onClick={onClose}
                title="Close upload tray"
                aria-label="Close upload tray"
                className="p-2 sm:p-1 rounded-[4px] text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live Linear Progress Bar */}
        <div className="h-[2px] w-full bg-[#e5e7eb]">
          <div
            className="h-full bg-[#111827] transition-[width] duration-300 ease-out"
            style={{ width: `${overallPct}%` }}
          />
        </div>

        {/* Compact File List (Hidden when collapsed) */}
        {!isCollapsed && (
          <>
            <div className="max-h-[240px] overflow-y-auto divide-y divide-[#f3f4f6]">
              {itemsStatus.map((item) => {
                const channels = Object.values(item.channelMap);
                return (
                  <div
                    key={item.itemId}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-[#fafafa]"
                    title={item.title}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-6 h-6 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[#374151] flex items-center justify-center shrink-0">
                        <FileVideo className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium text-[#111827] truncate">
                          {item.title}
                        </p>
                        {item.status === "uploading" && channels.length > 0 && (
                          <p className="text-[10.5px] text-[#6b7280] truncate tabular-nums">
                            {channels
                              .map(
                                (c) =>
                                  `${c.platform === "instagram" ? "IG" : c.platform === "facebook" ? "FB" : "YT"} ${
                                    c.status === "scheduled" || c.status === "published"
                                      ? "✓"
                                      : `${c.percentage}%`
                                  }`
                              )
                              .join(" · ")}
                          </p>
                        )}
                        {item.error && (
                          <p className="text-[10.5px] text-rose-600 truncate">
                            {item.error}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-[11px] font-medium">
                      {renderItemStatusBadge(item, true)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-3.5 py-2 border-t border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between gap-2">
              {!isFinished ? (
                <>
                  <span className="text-[11px] text-[#6b7280] truncate">
                    Running in background — keep tab open
                  </span>
                  <button
                    type="button"
                    disabled={isStopping}
                    onClick={onStopRemaining}
                    className="px-2 py-1 rounded-[4px] border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-medium hover:bg-rose-100 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {isStopping ? "Stopping…" : "Stop Remaining"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="text-[11.5px] font-medium text-[#6b7280] hover:text-[#111827] cursor-pointer"
                  >
                    Dismiss
                  </button>
                  <Link
                    href="/calendar"
                    onClick={onClose}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#111827] text-white text-[11.5px] font-semibold hover:bg-[#1f2937]"
                  >
                    <Calendar className="w-3 h-3" />
                    <span>Open Calendar</span>
                  </Link>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // Full Centered Modal View ("modal")
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-xl max-h-[90dvh] flex flex-col rounded-[6px] border border-[#e5e7eb] shadow-[0_24px_60px_rgba(17,24,39,0.2)] overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#e5e7eb] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[#111827]">
              {isFinished ? "Batch Scheduling Complete" : "Uploading & Scheduling Batch Queue"}
            </h3>
            <p className="text-[12px] text-[#6b7280] mt-0.5 tabular-nums">
              {isFinished
                ? `${successCount} of ${totalCount} video${totalCount !== 1 ? "s" : ""} scheduled successfully.`
                : `Processing video ${Math.min(currentIndex + 1, totalCount)} of ${totalCount} — minimize to browse other pages while uploading.`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-1 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[12px] font-semibold text-[#111827] tabular-nums">
              {completedCount}/{totalCount}
            </span>
            <button
              type="button"
              onClick={onMinimize}
              title="Minimize to corner tray"
              aria-label="Minimize to corner tray"
              className="p-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[#4b5563] hover:text-[#111827] hover:bg-[#f3f4f6] transition-colors cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          </div>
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
          <div className="px-4 sm:px-5 py-3.5 bg-[#f9fafb] border-b border-[#e5e7eb] space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                  className="bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <PlatformIcon
                      platform={(ch.platform || "youtube") as "youtube" | "facebook" | "instagram"}
                      variant="brand"
                      className="w-3.5 h-3.5"
                    />
                    <span className="text-[12px] font-medium text-[#111827] truncate">
                      {ch.channelName}
                    </span>
                    <span className="hidden sm:inline text-[11px] text-[#6b7280] shrink-0">
                      {ch.platform === "instagram"
                        ? "(Storage → Reel Queue)"
                        : ch.platform === "facebook"
                        ? "(FB Native Schedule)"
                        : "(YT Scheduled)"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-[11.5px] tabular-nums">
                    {ch.status === "failed" ? (
                      <span
                        className="inline-flex items-center gap-1 text-rose-600 font-medium truncate max-w-[160px]"
                        title={ch.error}
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Failed</span>
                      </span>
                    ) : ch.status === "scheduled" ? (
                      <span className="inline-flex items-center gap-1 text-amber-600 font-semibold">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>Scheduled</span>
                      </span>
                    ) : ch.status === "published" ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Published</span>
                      </span>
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
        <div className="flex-1 min-h-0 max-h-[280px] overflow-y-auto divide-y divide-[#f3f4f6]">
          {itemsStatus.map((item, idx) => (
            <div key={item.itemId} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[11px] font-mono text-[#6b7280] w-6 shrink-0 tabular-nums">
                  #{idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-[#111827] truncate">
                    {item.title}
                  </p>
                  {item.error && (() => {
                    const failedChannel = Object.values(item.channelMap).find(
                      (c) => c.status === "failed"
                    );
                    return (
                    <div className="mt-1 space-y-1">
                      <div className="flex flex-wrap items-start gap-1.5">
                        <p className="text-[11px] text-rose-700 break-words whitespace-pre-wrap flex-1 min-w-0">
                          {item.error}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopyBatchError(item)}
                          title="Copy error report"
                          className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border border-rose-200 bg-rose-50 text-[10.5px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          {copiedId === item.itemId ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <Link
                          href={buildFeedbackErrorUrl({
                            taskId: failedChannel?.taskId,
                            platform: failedChannel?.platform || "youtube",
                            channelName: failedChannel?.channelName,
                            videoTitle: item.title,
                            errorCode: failedChannel?.errorCode,
                            errorStage: failedChannel?.errorStage,
                            errorMessage: item.error,
                            route: "/upload",
                          })}
                          onClick={onClose}
                          className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border border-rose-300 bg-white text-[10.5px] font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                        >
                          <Bug className="w-3 h-3" />
                          <span>Report</span>
                        </Link>
                      </div>
                      {getUploadErrorHint(
                        failedChannel?.platform || "youtube",
                        item.error
                      ) && (
                        <p className="text-[10.5px] text-rose-600/90 leading-snug">
                          {getUploadErrorHint(
                            failedChannel?.platform || "youtube",
                            item.error
                          )}
                        </p>
                      )}
                    </div>
                    );
                  })()}
                  {Object.values(item.channelMap)
                    .filter((c) => Boolean(c.playlistWarning))
                    .map((c) => (
                      <p
                        key={`${item.itemId}-${c.channelId}-plwarn`}
                        className="text-[11px] text-amber-700 truncate"
                      >
                        {c.channelName} playlist note: {c.playlistWarning}
                      </p>
                    ))}
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-1.5 text-[11.5px] font-medium">
                {renderItemStatusBadge(item, false)}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#e5e7eb] bg-[#f9fafb] flex flex-wrap items-center justify-between gap-2 shrink-0">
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

          <div className="flex items-center gap-2">
            {!isFinished && (
              <button
                type="button"
                onClick={onMinimize}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Run in Background</span>
              </button>
            )}

            {isFinished && (
              <Link
                href="/calendar"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937]"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Open Content Calendar</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
