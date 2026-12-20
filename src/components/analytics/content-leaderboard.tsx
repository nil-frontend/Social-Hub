"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import type { VideoAnalyticsItem } from "@/types/analytics";
import { AppleCard } from "@/components/ui/apple/card";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import { PlatformIcon } from "@/components/ui/platform-icon";
import {
  Eye,
  Heart,
  MessageSquare,
  ExternalLink,
  Trophy,
  Bookmark,
  Radio,
  Clock,
} from "lucide-react";

interface ContentLeaderboardProps {
  videos: VideoAnalyticsItem[];
}

function VideoThumb({
  src,
  alt,
  fallback,
}: {
  src: string | null;
  alt: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return <>{fallback}</>;
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      className="object-cover"
      unoptimized
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export const ContentLeaderboard: React.FC<ContentLeaderboardProps> = ({ videos }) => {
  const [sortBy, setSortBy] = useState<"views" | "likes" | "comments">("views");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  useEffect(() => {
    setPage(1);
  }, [videos]);

  const handleSortChange = (next: "views" | "likes" | "comments") => {
    setSortBy(next);
    setPage(1);
  };

  const sortedVideos = [...videos].sort((a, b) => {
    if (sortBy === "likes") return b.likes - a.likes;
    if (sortBy === "comments") return b.comments - a.comments;
    return b.views - a.views;
  });

  const totalPages = Math.max(1, Math.ceil(sortedVideos.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleVideos = sortedVideos.slice(startIdx, startIdx + pageSize);

  const platformBadge = (p: string) => {
    if (p === "youtube") return <PlatformIcon platform="youtube" variant="brand" className="w-3.5 h-3.5" />;
    if (p === "facebook") return <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />;
    return <PlatformIcon platform="instagram" variant="brand" className="w-3.5 h-3.5" />;
  };

  return (
    <AppleCard variant="canvas" className="p-6 space-y-5 shadow-apple-soft">
      {/* Header & Sort Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-apple-ink flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>Top Performing Content Leaderboard</span>
          </h3>
          <p className="text-xs text-apple-ink-muted">
            Ranked breakdown of high-velocity videos across all distribution channels.
          </p>
        </div>

        {/* Sort Controls */}
        <div className="flex items-center bg-apple-parchment p-0.5 rounded-xl border border-apple-hairline text-xs font-medium">
          <button
            type="button"
            onClick={() => handleSortChange("views")}
            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${sortBy === "views"
                ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                : "text-apple-ink-muted hover:text-apple-ink"
              }`}
          >
            Views
          </button>
          <button
            type="button"
            onClick={() => handleSortChange("likes")}
            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${sortBy === "likes"
                ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                : "text-apple-ink-muted hover:text-apple-ink"
              }`}
          >
            Likes
          </button>
          <button
            type="button"
            onClick={() => handleSortChange("comments")}
            className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${sortBy === "comments"
                ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                : "text-apple-ink-muted hover:text-apple-ink"
              }`}
          >
            Comments
          </button>
        </div>
      </div>

      {/* Videos List Table */}
      {sortedVideos.length > 0 ? (
        <>
          <div className="divide-y divide-apple-hairline">
            {visibleVideos.map((item, idx) => {
              const rank = startIdx + idx;

              const rankBadge =
                rank === 0
                  ? "bg-amber-100 text-amber-900 border-amber-300"
                  : rank === 1
                    ? "bg-slate-200 text-slate-800 border-slate-300"
                    : rank === 2
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : "bg-apple-parchment text-apple-ink-muted border-apple-hairline";

              return (
                <div
                  key={item.id}
                  className="py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-apple-parchment/30 px-2 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Rank Badge */}
                    <span
                      className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 border ${rankBadge}`}
                    >
                      #{rank + 1}
                    </span>

                  {/* Thumbnail Preview */}
                  <div className="w-12 h-12 rounded-lg bg-apple-parchment border border-apple-hairline overflow-hidden shrink-0 flex items-center justify-center relative">
                    <VideoThumb
                      src={item.thumbnailUrl}
                      alt={item.title}
                      fallback={platformBadge(item.platform)}
                    />
                  </div>

                  {/* Title & Channel details */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      {platformBadge(item.platform)}
                      <span className="text-[11px] text-apple-ink-muted font-medium truncate">
                        {item.channelName}
                      </span>
                    </div>
                    <h4 className="text-[13px] font-semibold text-apple-ink truncate">
                      {item.title}
                    </h4>
                    {(item.reach != null ||
                      item.saved != null ||
                      item.avgWatchTimeSeconds != null ||
                      item.retentionPercent != null) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono text-neutral-600 tabular-nums">
                        {item.reach != null && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200">
                            <Radio className="w-2.5 h-2.5" /> {item.reach.toLocaleString()} reach
                          </span>
                        )}
                        {item.saved != null && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200">
                            <Bookmark className="w-2.5 h-2.5" /> {item.saved.toLocaleString()} saved
                          </span>
                        )}
                        {item.avgWatchTimeSeconds != null && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200">
                            <Clock className="w-2.5 h-2.5" /> {item.avgWatchTimeSeconds}s avg
                          </span>
                        )}
                        {item.retentionPercent != null && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {item.retentionPercent}% ret.
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Metrics & Watch Link */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 shrink-0 self-end sm:self-center font-mono text-xs">
                  <div className="text-right">
                    <span className="text-apple-ink font-bold block">
                      {item.views.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-apple-ink-muted font-sans flex items-center justify-end gap-1">
                      <Eye className="w-3 h-3" /> views
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-apple-ink font-bold block">
                      {item.likes.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-apple-ink-muted font-sans flex items-center justify-end gap-1">
                      <Heart className="w-3 h-3 text-rose-500" /> likes
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-apple-ink font-bold block">
                      {item.comments.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-apple-ink-muted font-sans flex items-center justify-end gap-1">
                      <MessageSquare className="w-3 h-3 text-blue-500" /> comments
                    </span>
                  </div>

                  {sanitizeSafeHttpUrl(item.platformUrl) && (
                    <a
                      href={sanitizeSafeHttpUrl(item.platformUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg text-apple-ink-muted hover:text-apple-blue hover:bg-apple-parchment transition-colors"
                      title="Watch live on platform"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
          </div>

          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            totalCount={sortedVideos.length}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            pageSizeOptions={[10, 15, 30, 50, 100]}
            itemLabel="videos"
          />
        </>
      ) : (
        <div className="text-center py-12 space-y-2">
          <p className="text-sm font-medium text-apple-ink">No published videos found yet</p>
          <p className="text-xs text-apple-ink-muted max-w-sm mx-auto">
            Once you distribute videos through YouTube, Facebook, or Instagram, their live view and engagement counts will appear here.
          </p>
        </div>
      )}
    </AppleCard>
  );
};
