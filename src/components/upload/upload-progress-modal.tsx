"use client";

import React, { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { formatBytes } from "@/lib/utils";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import {
  buildErrorDiagnosticReport,
  buildFeedbackErrorUrl,
  getUploadErrorHint,
} from "@/lib/utils/error-hints";
import type { ChannelUploadProgress } from "@/lib/youtube/dispatcher";
import { 
  ExternalLink, 
  CheckCircle2, 
  AlertCircle, 
  Clock,
  Loader2, 
  ArrowRight,
  RotateCcw,
  Pencil,
  Copy,
  Check,
  Bug,
} from "lucide-react";

interface UploadProgressModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRetryFailed?: () => void;
  onEditAndRetry?: () => void;
  isRetrying?: boolean;
  videoTitle: string;
  progressMap: Record<string, ChannelUploadProgress>;
}

export const UploadProgressModal: React.FC<UploadProgressModalProps> = ({
  isOpen,
  onClose,
  onRetryFailed,
  onEditAndRetry,
  isRetrying = false,
  videoTitle,
  progressMap,
}) => {
  const [copiedChannelId, setCopiedChannelId] = useState<string | null>(null);

  if (!isOpen) return null;

  const channelList = Object.values(progressMap);
  const isAllFinished =
    channelList.length > 0 &&
    channelList.every(
      (c) => c.status === "published" || c.status === "scheduled" || c.status === "failed"
    );
  const successCount = channelList.filter(
    (c) => c.status === "published" || c.status === "scheduled"
  ).length;
  const failureCount = channelList.filter((c) => c.status === "failed").length;

  const handleCopyError = async (channel: ChannelUploadProgress) => {
    const report = buildErrorDiagnosticReport({
      platform: channel.platform || "unknown",
      channelName: channel.channelName,
      videoTitle,
      error: channel.error || "Unknown upload error",
      errorCode: channel.errorCode,
      errorStage: channel.errorStage,
    });

    try {
      await navigator.clipboard.writeText(report);
      setCopiedChannelId(channel.channelId);
      toast.success("Error details copied for reporting.");
      setTimeout(() => setCopiedChannelId(null), 2000);
    } catch {
      toast.error("Could not copy error details.");
    }
  };

  const badgeVariant = !isAllFinished
    ? "neutral"
    : failureCount > 0 && successCount === 0
    ? "error"
    : failureCount > 0
    ? "warning"
    : "success";

  const badgeLabel = !isAllFinished
    ? "Broadcasting Videos..."
    : failureCount > 0 && successCount === 0
    ? "Distribution Failed"
    : failureCount > 0
    ? "Completed with Issues"
    : "Distribution Complete";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/45">
      <AppleCard
        variant="canvas"
        className="w-full max-w-xl p-4 sm:p-6 rounded-[8px] shadow-apple-product space-y-5 max-h-[90dvh] flex flex-col"
      >
        {/* Modal Header */}
        <div className="space-y-1 text-center sm:text-left">
          <div className="flex items-center justify-between">
            <AppleBadge variant={badgeVariant}>
              {badgeLabel}
            </AppleBadge>
            <span className="text-xs text-apple-ink-muted tabular-nums">
              {successCount}/{channelList.length} Finished
            </span>
          </div>

          <h3 className="text-2xl font-semibold tracking-tight text-apple-ink truncate pt-1">
            {videoTitle}
          </h3>
          <p className="text-xs text-apple-ink-muted">
            Multi-platform streaming across your connected social channels.
          </p>
        </div>

        {/* Channel Progress Rows List */}
        <div className="space-y-3 overflow-y-auto pr-1 flex-1">
          {channelList.map((channel) => {
            const isUploading = channel.status === "uploading";
            const isSuccess = channel.status === "published" || channel.status === "scheduled";
            const isScheduled = channel.status === "scheduled";
            const isFailed = channel.status === "failed";
            const isThumbnail = channel.status === "thumbnail";
            const isInitiating = channel.status === "initiating";

            const isYouTube = channel.platform === "youtube";
            const isFacebook = channel.platform === "facebook";
            const isInstagram = channel.platform === "instagram";

            return (
              <div
                key={channel.channelId}
                className="p-3.5 sm:p-4 rounded-xl border border-apple-hairline bg-apple-parchment/40 space-y-2.5"
              >
                {/* Channel Header */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <ChannelAvatar
                      src={channel.avatarUrl}
                      alt={channel.channelName}
                      platform={channel.platform || "youtube"}
                      channelId={channel.channelId}
                      showPlatformBadge
                      className="w-8 h-8 rounded-lg"
                      iconClassName="w-4 h-4"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-[13px] font-medium text-apple-ink truncate">
                          {channel.channelName}
                        </p>
                        {isFacebook && (
                          <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.2 rounded">FB</span>
                        )}
                        {isInstagram && (
                          <span className="text-[10px] font-semibold text-pink-600 bg-pink-50 px-1.5 py-0.2 rounded">IG</span>
                        )}
                        {isYouTube && (
                          <span className="text-[10px] font-semibold text-red-600 bg-red-50 px-1.5 py-0.2 rounded">YT</span>
                        )}
                      </div>
                      <p className="text-[11px] text-apple-ink-muted truncate">
                        {isInitiating && "Requesting upload session..."}
                        {isUploading && `Uploading • ${formatBytes(channel.speedBytesPerSec)}/s`}
                        {isThumbnail && "Attaching custom thumbnail..."}
                        {isScheduled && "Queued for scheduled release"}
                        {channel.status === "published" && "Published successfully"}
                        {isFailed && "Upload failed — review details below"}
                        {channel.status === "pending" && "Waiting..."}
                      </p>
                      {channel.playlistWarning && (
                        <p className="text-[11px] text-amber-700 leading-snug mt-0.5">
                          Playlist note: {channel.playlistWarning}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Status Indicator & Watch Link */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isUploading && (
                      <span className="text-xs font-semibold text-apple-blue">
                        {channel.percentage}%
                      </span>
                    )}

                    {isSuccess && sanitizeSafeHttpUrl(channel.videoUrl) && (
                      <a
                        href={sanitizeSafeHttpUrl(channel.videoUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 text-xs border px-2.5 py-1 rounded-[4px] font-medium transition-colors ${
                          isScheduled
                            ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                        }`}
                      >
                        {isScheduled ? (
                          <Clock className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        <span>
                          {isScheduled
                            ? "Preview"
                            : isFacebook
                            ? "View on FB"
                            : isInstagram
                            ? "View Reel"
                            : "Watch"}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}

                    {isScheduled && !channel.videoUrl && (
                      <span className="text-xs text-amber-700 flex items-center gap-1 font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Scheduled</span>
                      </span>
                    )}

                    {channel.status === "published" && !channel.videoUrl && (
                      <span className="text-xs text-emerald-600 flex items-center gap-1 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Uploaded</span>
                      </span>
                    )}

                    {isFailed && (
                      <span className="text-xs text-rose-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Error</span>
                      </span>
                    )}

                    {(isInitiating || isThumbnail) && (
                      <Loader2 className="w-4 h-4 text-apple-blue animate-spin" />
                    )}
                  </div>
                </div>

                {/* Actionable Error Details & Copy / Report */}
                {isFailed && (
                  <div className="p-2.5 rounded-[6px] border border-rose-200 bg-rose-50/80 space-y-1.5 text-[11.5px]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        {channel.errorCode && (
                          <span className="inline-block text-[10px] font-mono px-1.5 py-0.2 rounded-[4px] bg-white border border-rose-200 text-rose-700">
                            {channel.errorCode}
                          </span>
                        )}
                        <p className="text-rose-800 font-medium break-words whitespace-pre-wrap">
                          {channel.error || "Unknown upload error occurred."}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyError(channel)}
                          title="Copy error report"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-rose-200 bg-white text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          {copiedChannelId === channel.channelId ? (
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
                            taskId: channel.taskId,
                            platform: channel.platform || "youtube",
                            channelName: channel.channelName,
                            videoTitle,
                            errorCode: channel.errorCode,
                            errorStage: channel.errorStage,
                            errorMessage: channel.error,
                            route: "/upload",
                          })}
                          onClick={onClose}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-rose-300 bg-white text-[11px] font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                        >
                          <Bug className="w-3 h-3" />
                          <span>Report</span>
                        </Link>
                      </div>
                    </div>
                    {getUploadErrorHint(channel.platform || "youtube", channel.error) && (
                      <p className="text-[11px] text-rose-700/90 leading-relaxed">
                        {getUploadErrorHint(channel.platform || "youtube", channel.error)}
                      </p>
                    )}
                  </div>
                )}

                {/* Sharp Progress Bar (Emerald for completed published & scheduled) */}
                <div className="w-full bg-neutral-100 h-1.5 rounded-[2px] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 rounded-[2px] ${
                      isFailed
                        ? "bg-rose-500"
                        : isSuccess
                        ? "bg-emerald-500"
                        : "bg-neutral-900"
                    }`}
                    style={{
                      width: isSuccess ? "100%" : `${channel.percentage}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div className="pt-4 border-t border-apple-divider-soft flex flex-wrap items-center justify-between gap-3 shrink-0">
          <Link
            href="/history"
            onClick={onClose}
            className="text-xs text-apple-ink-muted hover:text-apple-blue transition-colors flex items-center gap-1"
          >
            <span>View all in Publishing History</span>
            <ArrowRight className="w-3 h-3" />
          </Link>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {isAllFinished && failureCount > 0 && (
              <>
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={onEditAndRetry ?? onClose}
                  disabled={isRetrying}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit &amp; Re-upload</span>
                </AppleButton>

                {onRetryFailed && (
                  <AppleButton
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={onRetryFailed}
                    isLoading={isRetrying}
                    loadingText="Retrying..."
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Failed ({failureCount})</span>
                  </AppleButton>
                )}
              </>
            )}

            <AppleButton
              size="md"
              onClick={onClose}
              disabled={!isAllFinished || isRetrying}
            >
              <span>{isAllFinished ? "Done" : "Broadcasting in progress..."}</span>
            </AppleButton>
          </div>
        </div>
      </AppleCard>
    </div>
  );
};
