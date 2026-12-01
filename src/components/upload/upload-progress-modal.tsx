"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { formatBytes } from "@/lib/utils";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import type { ChannelUploadProgress } from "@/lib/youtube/dispatcher";
import { 
  Tv, 
  ExternalLink, 
  CheckCircle2, 
  AlertCircle, 
  Clock,
  Loader2, 
  Sparkles,
  ArrowRight,
  Share2,
  Instagram
} from "lucide-react";

interface UploadProgressModalProps {
  isOpen: boolean;
  onClose: () => void;
  videoTitle: string;
  progressMap: Record<string, ChannelUploadProgress>;
}

export const UploadProgressModal: React.FC<UploadProgressModalProps> = ({
  isOpen,
  onClose,
  videoTitle,
  progressMap,
}) => {
  if (!isOpen) return null;

  const channelList = Object.values(progressMap);
  const isAllFinished = channelList.every(
    (c) => c.status === "published" || c.status === "scheduled" || c.status === "failed"
  );
  const successCount = channelList.filter(
    (c) => c.status === "published" || c.status === "scheduled"
  ).length;
  const failureCount = channelList.filter((c) => c.status === "failed").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/45">
      <AppleCard
        variant="canvas"
        className="w-full max-w-xl p-6 rounded-[8px] shadow-apple-product space-y-5 max-h-[90vh] flex flex-col"
      >
        {/* Modal Header */}
        <div className="space-y-1 text-center sm:text-left">
          <div className="flex items-center justify-between">
            <AppleBadge variant={isAllFinished ? "success" : "neutral"}>
              {isAllFinished ? "Distribution Complete" : "Broadcasting Videos..."}
            </AppleBadge>
            <span className="text-xs text-apple-ink-muted">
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

            const fallbackBg = isYouTube
              ? "bg-red-50 text-red-600"
              : isFacebook
              ? "bg-blue-50 text-blue-600"
              : isInstagram
              ? "bg-pink-50 text-pink-600"
              : "bg-apple-pearl text-apple-ink-muted";

            return (
              <div
                key={channel.channelId}
                className="p-4 rounded-xl border border-apple-hairline bg-apple-parchment/40 space-y-2.5"
              >
                {/* Channel Header */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg overflow-hidden ${fallbackBg} shrink-0 flex items-center justify-center`}>
                      {channel.avatarUrl ? (
                        <Image
                          src={channel.avatarUrl}
                          alt={channel.channelName}
                          width={32}
                          height={32}
                          className="object-cover w-full h-full"
                          unoptimized
                        />
                      ) : isYouTube ? (
                        <Tv className="w-4 h-4" />
                      ) : isFacebook ? (
                        <Share2 className="w-4 h-4" />
                      ) : (
                        <Instagram className="w-4 h-4" />
                      )}
                    </div>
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
                        {isFailed && `Failed: ${channel.error}`}
                        {channel.status === "pending" && "Waiting..."}
                      </p>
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

                {/* Sharp 2px Progress Bar */}
                <div className="w-full bg-neutral-100 h-1.5 rounded-[2px] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 rounded-[2px] ${
                      isFailed
                        ? "bg-rose-500"
                        : isScheduled
                        ? "bg-amber-500"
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
        <div className="pt-4 border-t border-apple-divider-soft flex items-center justify-between gap-4">
          <Link
            href="/history"
            onClick={onClose}
            className="text-xs text-apple-ink-muted hover:text-apple-blue transition-colors flex items-center gap-1"
          >
            <span>View all in Publishing History</span>
            <ArrowRight className="w-3 h-3" />
          </Link>

          <AppleButton
            size="md"
            onClick={onClose}
            disabled={!isAllFinished}
          >
            <span>{isAllFinished ? "Done" : "Broadcasting in progress..."}</span>
          </AppleButton>
        </div>
      </AppleCard>
    </div>
  );
};
