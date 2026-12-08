import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AlertBanner } from "@/components/ui/alert-banner";
import { InstagramTesterBanner } from "@/components/dashboard/instagram-tester-banner";
import { LocalTime } from "@/components/ui/local-time";
import { getConnectedChannels } from "@/app/actions/channels";
import { getMyInstagramTesterRequestsAction } from "@/app/actions/instagram-requests";
import { getPublishStats, getPublishHistory } from "@/app/actions/tasks";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import {
  Tv,
  UploadCloud,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Plus,
  ArrowRight,
  ExternalLink,
  AlertCircle,
  Loader2,
  Calendar,
  Share2,
  Instagram,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [channels, stats, history, igRequests] = await Promise.all([
    getConnectedChannels(),
    getPublishStats(),
    getPublishHistory(),
    getMyInstagramTesterRequestsAction(),
  ]);

  const connectedIgHandles = new Set(
    channels
      .filter((c) => c.platform === "instagram" && c.is_active)
      .map((c) =>
        (
          (typeof c.platform_metadata?.username === "string"
            ? c.platform_metadata.username
            : c.account_name) || ""
        )
          .replace(/^@+/, "")
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );

  const activeIgRequests = igRequests.filter(
    (req) =>
      (req.status === "pending_admin" || req.status === "invite_sent") &&
      !connectedIgHandles.has(req.instagram_username.toLowerCase())
  );

  const activeChannels = channels.filter((c) => c.is_active);
  const inactiveChannels = channels.filter((c) => !c.is_active);
  const recentTasks = history.slice(0, 5);

  return (
    <WorkspaceShell
      title="Overview"
      subtitle="Workspace"
      action={
        <Link href="/upload">
          <AppleButton size="sm">
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Distribute Video</span>
          </AppleButton>
        </Link>
      }
    >
      <div className="space-y-6">
        <InstagramTesterBanner requests={activeIgRequests} />

        {inactiveChannels.length > 0 && (
          <AlertBanner
            variant="warning"
            title={`${inactiveChannels.length} connected account${inactiveChannels.length > 1 ? "s require" : " requires"} attention`}
            action={
              <Link href="/channels">
                <AppleButton size="sm" variant="secondary">
                  Review Channels
                </AppleButton>
              </Link>
            }
          >
            {inactiveChannels.map((c) => c.account_name).join(", ")} {inactiveChannels.length > 1 ? "are" : "is"} paused or has an expired token.
          </AlertBanner>
        )}

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <AppleCard variant="canvas" className="p-5">
            <div className="flex items-center justify-between text-neutral-500 mb-2">
              <span className="text-[12.5px] font-medium">Connected Channels</span>
              <Tv className="w-4 h-4 text-neutral-400" strokeWidth={1.65} />
            </div>
            <div className="text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">
              {channels.length}
            </div>
            <p className="text-xs text-neutral-500 mt-1.5 tabular-nums">
              {activeChannels.length} active channels ready
            </p>
          </AppleCard>

          <AppleCard variant="canvas" className="p-5">
            <div className="flex items-center justify-between text-neutral-500 mb-2">
              <span className="text-[12.5px] font-medium">Total Published</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" strokeWidth={1.65} />
            </div>
            <div className="text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">
              {stats.totalPublished}
            </div>
            <p className="text-xs text-neutral-500 mt-1.5">
              Completed distributions across platforms
            </p>
          </AppleCard>

          <AppleCard variant="canvas" className="p-5">
            <div className="flex items-center justify-between text-neutral-500 mb-2">
              <span className="text-[12.5px] font-medium">Scheduled Queue</span>
              <Clock className="w-4 h-4 text-neutral-500" strokeWidth={1.65} />
            </div>
            <div className="text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">
              {stats.totalScheduled}
            </div>
            <p className="text-xs text-neutral-500 mt-1.5">
              Upcoming releases across YT, FB & IG
            </p>
          </AppleCard>
        </div>

        {/* Action Center */}
        <AppleCard variant="canvas" className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="max-w-xl space-y-1.5">
              <AppleBadge variant={channels.length > 0 ? "success" : "neutral"} size="sm">
                {channels.length > 0 ? "Pipeline Ready" : "Step 1 • Connect Accounts"}
              </AppleBadge>
              <h2 className="text-lg font-semibold tracking-tight text-neutral-900">
                {channels.length > 0
                  ? "Distribute your next video"
                  : "Connect your social channels"}
              </h2>
              <p className="text-[13.5px] text-neutral-600 leading-relaxed">
                {channels.length > 0
                  ? `You have ${channels.length} connected channel${channels.length > 1 ? "s" : ""}. Upload once to publish immediately or schedule across YouTube, Facebook Pages, and Instagram Reels.`
                  : "Connect YouTube channels, Facebook Pages, or Instagram Professional accounts to start cross-publishing from one workspace."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {channels.length > 0 ? (
                <Link href="/upload">
                  <AppleButton>
                    <UploadCloud className="w-4 h-4" />
                    <span>Start Distribution</span>
                  </AppleButton>
                </Link>
              ) : (
                <Link href="/channels">
                  <AppleButton>
                    <Plus className="w-4 h-4" />
                    <span>Connect Channel</span>
                  </AppleButton>
                </Link>
              )}
              <Link href="/channels">
                <AppleButton variant="secondary">
                  <span>Manage Channels ({channels.length})</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </AppleButton>
              </Link>
            </div>
          </div>
        </AppleCard>

        {/* Recent Activity Section */}
        {recentTasks.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-neutral-900">
                  Recent Distribution Activity
                </h3>
                <p className="text-xs text-neutral-500">
                  Latest publishing and queued tasks across your channels.
                </p>
              </div>
              <Link href="/history">
                <AppleButton variant="ghost" size="sm">
                  <span>View all</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </AppleButton>
              </Link>
            </div>

            <div className="space-y-2">
              {recentTasks.map((task) => {
                const isPublished = task.status === "published";
                const isScheduledStatus = task.status === "scheduled";
                const isFailed = task.status === "failed";
                const isProcessing = task.status === "processing" || task.status === "uploading";
                const isPending = task.status === "pending";

                const isScheduledRelease = Boolean(task.scheduled_publish_at);
                const isFutureScheduled =
                  isScheduledRelease &&
                  new Date(task.scheduled_publish_at!) > new Date();

                const watchUrl = sanitizeSafeHttpUrl(
                  task.platform_video_url ||
                    (task.platform_video_id && task.platform === "youtube"
                      ? `https://youtu.be/${encodeURIComponent(task.platform_video_id)}`
                      : null)
                );

                return (
                  <AppleCard key={task.id} variant="canvas" className="p-3.5 hover:border-neutral-300">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        {task.channel_avatar_url ? (
                          <img
                            src={task.channel_avatar_url}
                            alt={task.channel_name}
                            className="w-8 h-8 rounded-[6px] border border-neutral-200 object-cover shrink-0"
                          />
                        ) : task.platform === "facebook" ? (
                          <div className="w-8 h-8 rounded-[6px] bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shrink-0">
                            <Share2 className="w-4 h-4" />
                          </div>
                        ) : task.platform === "instagram" ? (
                          <div className="w-8 h-8 rounded-[6px] bg-fuchsia-50 text-fuchsia-600 border border-fuchsia-200 flex items-center justify-center shrink-0">
                            <Instagram className="w-4 h-4" />
                          </div>
                        ) : (
                          <div className="w-8 h-8 rounded-[6px] bg-red-50 text-red-600 border border-red-200 flex items-center justify-center shrink-0">
                            <Tv className="w-4 h-4" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <h4 className="text-[13.5px] font-medium text-neutral-900 truncate">
                            {task.video_title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                            <span className="truncate max-w-[160px] font-medium text-neutral-700 flex items-center gap-1.5">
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
                              <LocalTime date={task.created_at} format="short" />
                            </span>
                            {task.scheduled_publish_at && (
                              <>
                                <span>•</span>
                                <span className="text-neutral-700 font-medium flex items-center gap-1 bg-neutral-100 px-1.5 py-0.5 rounded-[4px] border border-neutral-200 tabular-nums">
                                  <Calendar className="w-3 h-3 text-neutral-500" />
                                  <LocalTime date={task.scheduled_publish_at} format="short" />
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {(isScheduledStatus || (isPublished && isFutureScheduled)) && (
                          <AppleBadge variant="warning" size="sm">
                            <Clock className="w-3 h-3" />
                            <span>Scheduled</span>
                          </AppleBadge>
                        )}
                        {isPublished && !isFutureScheduled && (
                          <AppleBadge variant="success" size="sm">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Published</span>
                          </AppleBadge>
                        )}
                        {isProcessing && (
                          <AppleBadge variant="warning" size="sm">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>{task.progress_percent}%</span>
                          </AppleBadge>
                        )}
                        {isPending && (
                          <AppleBadge variant="neutral" size="sm">
                            <Clock className="w-3 h-3" />
                            <span>Queued</span>
                          </AppleBadge>
                        )}
                        {isFailed && (
                          <AppleBadge variant="error" size="sm">
                            <AlertCircle className="w-3 h-3" />
                            <span>Failed</span>
                          </AppleBadge>
                        )}

                        {watchUrl && (
                          <a
                            href={watchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-[4px] text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors"
                            title="Open video"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </AppleCard>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
