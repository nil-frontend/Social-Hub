import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AppleButton } from "@/components/ui/apple/button";
import { LocalTime } from "@/components/ui/local-time";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { RetryTaskButton } from "@/components/history/retry-task-button";
import { HistoryViewSwitcher } from "@/components/history/history-view-switcher";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { getPublishHistoryPage } from "@/app/actions/tasks";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { buildFeedbackErrorUrl, getUploadErrorHint } from "@/lib/utils/error-hints";
import {
  Clock,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  UploadCloud,
  Layers,
  Calendar,
  XCircle,
  Bug,
} from "lucide-react";

export const dynamic = "force-dynamic";

const ALLOWED_HISTORY_PAGE_SIZES = [10, 20, 50, 100] as const;

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; pageSize?: string }>;
}) {
  const resolvedParams = await searchParams;
  const parsedPage = Number.parseInt(resolvedParams?.page || "1", 10);
  const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const parsedSize = Number.parseInt(resolvedParams?.pageSize || "20", 10);
  const currentPageSize = ALLOWED_HISTORY_PAGE_SIZES.includes(
    parsedSize as (typeof ALLOWED_HISTORY_PAGE_SIZES)[number]
  )
    ? parsedSize
    : 20;

  const { tasks, totalCount, page, pageSize } = await getPublishHistoryPage({
    page: currentPage,
    pageSize: currentPageSize,
  });

  return (
    <WorkspaceShell
      title="Publish History"
      subtitle="Distribution Activity & Logs"
      action={
        <Link href="/upload">
          <AppleButton size="sm">
            <UploadCloud className="w-3.5 h-3.5" />
            <span>New Upload</span>
          </AppleButton>
        </Link>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-neutral-900">
              Distribution Activity
            </h2>
            <p className="text-xs text-neutral-500">
              Audit log of uploads, scheduled Instagram queues, processing states, and live URLs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <HistoryViewSwitcher active="all" />
            {totalCount > 0 && (
              <div className="text-xs text-neutral-600 flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-[4px] border border-neutral-200 tabular-nums">
                <Layers className="w-3.5 h-3.5 text-neutral-400" />
                <span>{totalCount} broadcast task{totalCount > 1 ? "s" : ""}</span>
              </div>
            )}
          </div>
        </div>

        {totalCount === 0 ? (
          <AppleCard variant="canvas" className="p-10 text-center flex flex-col items-center">
            <div className="w-12 h-12 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-500 flex items-center justify-center mb-3">
              <Clock className="w-5 h-5" />
            </div>
            <h3 className="text-[16px] font-semibold text-neutral-900 mb-1">
              No publishing activity yet
            </h3>
            <p className="text-[13px] text-neutral-500 max-w-md leading-relaxed mb-5">
              When you distribute or schedule videos across connected channels, real-time statuses and watch links will appear here.
            </p>
            <Link href="/upload">
              <AppleButton>
                <UploadCloud className="w-4 h-4" />
                <span>Distribute Your First Video</span>
              </AppleButton>
            </Link>
          </AppleCard>
        ) : (
          <div className="space-y-2.5">
            {tasks.map((task) => {
              const effectiveStatus = resolveEffectiveTaskStatus({
                status: task.status,
                platform: task.platform,
                scheduledPublishAt: task.scheduled_publish_at,
              });
              const isPublished = effectiveStatus === "published";
              const isScheduledStatus = effectiveStatus === "scheduled";
              const isCancelled = effectiveStatus === "cancelled";
              const isFailed = effectiveStatus === "failed";
              const isProcessing = effectiveStatus === "processing";
              const isPending = effectiveStatus === "pending";

              const watchUrl = sanitizeSafeHttpUrl(
                task.platform_video_url ||
                  (task.platform_video_id && task.platform === "youtube"
                    ? `https://youtu.be/${encodeURIComponent(task.platform_video_id)}`
                    : null)
              );

              return (
                <AppleCard key={task.id} variant="canvas" className="p-4 hover:border-neutral-300">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    {/* Left: Video & Channel Details */}
                    <div className="flex items-start gap-3 min-w-0">
                      <ChannelAvatar
                        src={task.channel_avatar_url}
                        alt={task.channel_name}
                        platform={task.platform || "youtube"}
                        channelId={task.social_account_id}
                        showPlatformBadge
                        className="w-9 h-9 rounded-[6px] border border-neutral-200 mt-0.5"
                        iconClassName="w-4 h-4"
                      />

                      <div className="min-w-0 space-y-1">
                        <h4 className="text-[14px] font-semibold text-neutral-900 truncate">
                          {task.video_title}
                        </h4>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                          <span className="font-medium text-neutral-800 truncate max-w-[180px] flex items-center gap-1.5">
                            <span>{task.channel_name}</span>
                            {task.platform === "facebook" && (
                              <AppleBadge variant="facebook" size="sm">FB</AppleBadge>
                            )}
                            {task.platform === "instagram" && (
                              <AppleBadge variant="instagram" size="sm">IG</AppleBadge>
                            )}
                            {task.platform === "youtube" && (
                              <AppleBadge variant="youtube" size="sm">YT</AppleBadge>
                            )}
                          </span>
                          <span>•</span>
                          <span className="tabular-nums">
                            <span className="text-neutral-600">Created:</span>{" "}
                            <LocalTime date={task.created_at} />
                          </span>
                          {task.scheduled_publish_at && (
                            <>
                              <span>•</span>
                              <span className="text-neutral-700 font-medium flex items-center gap-1 bg-neutral-100 px-1.5 py-0.5 rounded-[4px] border border-neutral-200 tabular-nums">
                                <Calendar className="w-3 h-3 text-neutral-500" />
                                <span>{isPublished ? "Live at:" : "Scheduled:"}</span>
                                <LocalTime date={task.scheduled_publish_at} />
                              </span>
                            </>
                          )}
                          {task.platform_video_id && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-[11px] text-neutral-500">
                                ID: {task.platform_video_id}
                              </span>
                            </>
                          )}
                        </div>

                        {(task.error_message || isFailed) && (
                          <div className="mt-1.5 p-2.5 rounded-[6px] border border-rose-200 bg-rose-50/85 space-y-1 max-w-full">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {task.error_code && (
                                <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-rose-700">
                                  {task.error_code}
                                </span>
                              )}
                              {task.error_stage && (
                                <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-neutral-600">
                                  {task.error_stage}
                                </span>
                              )}
                              {(task.retry_count ?? 0) > 0 && (
                                <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-neutral-600">
                                  Attempts: {task.retry_count}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-rose-800 break-words">
                              {task.error_message || "Publishing failed before an error detail was recorded."}
                            </p>
                            {getUploadErrorHint(task.platform || "youtube", task.error_message) && (
                              <p className="text-[11px] text-rose-700/90 leading-snug">
                                {getUploadErrorHint(task.platform || "youtube", task.error_message)}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Status Badge, Retry & Watch Link */}
                    <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-neutral-100">
                      <div>
                        {isScheduledStatus && (
                          <AppleBadge variant="warning" size="md">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Scheduled Drop</span>
                          </AppleBadge>
                        )}
                        {isPublished && (
                          <AppleBadge variant="success" size="md">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Live</span>
                          </AppleBadge>
                        )}
                        {isProcessing && (
                          <AppleBadge variant="warning" size="md">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Processing ({task.progress_percent}%)</span>
                          </AppleBadge>
                        )}
                        {isPending && (
                          <AppleBadge variant="neutral" size="md">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Queued</span>
                          </AppleBadge>
                        )}
                        {isCancelled && (
                          <AppleBadge variant="neutral" size="md">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Cancelled</span>
                          </AppleBadge>
                        )}
                        {isFailed && (
                          <AppleBadge variant="error" size="md">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </AppleBadge>
                        )}
                      </div>

                      {isFailed &&
                        task.platform === "instagram" &&
                        Boolean(task.storage_path || task.hosted_video_url) && (
                        <RetryTaskButton taskId={task.id} />
                      )}

                      {(isFailed || Boolean(task.error_message)) && (
                        <Link
                          href={buildFeedbackErrorUrl({
                            taskId: task.id,
                            platform: task.platform,
                            channelName: task.channel_name,
                            videoTitle: task.video_title,
                            errorCode: task.error_code,
                            errorStage: task.error_stage,
                            errorMessage: task.error_message,
                            route: "/history",
                          })}
                          className="inline-flex"
                        >
                          <AppleButton variant="ghost" size="sm">
                            <Bug className="w-3.5 h-3.5 text-rose-600" />
                            <span>Report Error</span>
                          </AppleButton>
                        </Link>
                      )}

                      {watchUrl ? (
                        <a
                          href={watchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex"
                        >
                          <AppleButton variant="secondary" size="sm">
                            <span>
                              {task.platform === "facebook"
                                ? "View on FB"
                                : task.platform === "instagram"
                                ? "View Reel"
                                : "Watch"}
                            </span>
                            <ExternalLink className="w-3 h-3" />
                          </AppleButton>
                        </a>
                      ) : isProcessing ? (
                        <span className="text-xs text-neutral-500">
                          Processing...
                        </span>
                      ) : null}
                    </div>
                  </div>
                </AppleCard>
              );
            })}

            <PaginationBar
              page={page}
              pageSize={pageSize}
              totalCount={totalCount}
              itemLabel="tasks"
              basePath="/history"
              defaultPageSize={20}
              pageSizeOptions={[10, 20, 50, 100]}
              className="rounded-[6px] border border-neutral-200 bg-white mt-3"
            />
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
