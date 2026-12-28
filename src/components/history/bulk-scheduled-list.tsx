"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AppleButton } from "@/components/ui/apple/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { LocalTime } from "@/components/ui/local-time";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { deleteBatchAction } from "@/app/actions/batch-scheduled";
import { buildFeedbackErrorUrl } from "@/lib/utils/error-hints";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { ScheduledBatchGroup, ScheduledBatchItem } from "@/types/batch-scheduled";
import {
  Layers,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Pencil,
  Eye,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Bug,
  UploadCloud,
  Trash2,
} from "lucide-react";

type BatchFilter = "all" | "scheduled" | "live" | "failed";

function renderItemBadge(item: ScheduledBatchItem) {
  if (item.status === "live") {
    return (
      <AppleBadge variant="success" size="sm">
        <CheckCircle2 className="w-3 h-3" />
        <span>Live</span>
      </AppleBadge>
    );
  }
  if (item.status === "partial_live") {
    return (
      <AppleBadge variant="warning" size="sm">
        <Clock className="w-3 h-3" />
        <span>Partial Live</span>
      </AppleBadge>
    );
  }
  if (item.status === "processing") {
    return (
      <AppleBadge variant="warning" size="sm">
        <Loader2 className="w-3 h-3 animate-spin" />
        <span>Processing</span>
      </AppleBadge>
    );
  }
  if (item.status === "failed") {
    return (
      <AppleBadge variant="error" size="sm">
        <AlertCircle className="w-3 h-3" />
        <span>Failed</span>
      </AppleBadge>
    );
  }
  if (item.status === "mixed") {
    return (
      <AppleBadge variant="warning" size="sm">
        <AlertCircle className="w-3 h-3" />
        <span>Scheduled / Failed</span>
      </AppleBadge>
    );
  }
  return (
    <AppleBadge variant="warning" size="sm">
      <Clock className="w-3 h-3" />
      <span>Scheduled</span>
    </AppleBadge>
  );
}

interface BulkScheduledListProps {
  batches: ScheduledBatchGroup[];
}

export function BulkScheduledList({ batches: initialBatches }: BulkScheduledListProps) {
  const router = useRouter();
  const [batches, setBatches] = useState<ScheduledBatchGroup[]>(initialBatches);
  const [filter, setFilter] = useState<BatchFilter>("all");
  const [deleteTarget, setDeleteTarget] = useState<ScheduledBatchGroup | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (initialBatches[0]) init[initialBatches[0].batchKey] = true;
    return init;
  });

  useEffect(() => {
    setBatches(initialBatches);
  }, [initialBatches]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleConfirmDeleteBatch = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await deleteBatchAction(deleteTarget.batchKey, "delete");
      if (res.success) {
        setBatches((prev) => prev.filter((b) => b.batchKey !== deleteTarget.batchKey));
        if (res.warnings.length > 0) {
          toast(
            `Deleted batch (${res.cancelledCount} scheduled cancelled). Note: ${res.warnings[0]}`,
            { duration: 6000 }
          );
        } else if (res.cancelledCount > 0) {
          toast.success(
            `Deleted batch and cancelled ${res.cancelledCount} scheduled drop${
              res.cancelledCount === 1 ? "" : "s"
            }.`
          );
        } else {
          toast.success("Removed batch from Bulk Scheduled view.");
        }
        setDeleteTarget(null);
        router.refresh();
      } else {
        toast.error(res.error || "Could not delete batch.");
      }
    } catch (err) {
      toast.error(formatClientActionError(err, "Could not delete batch."));
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredBatches = batches.filter((batch) => {
    if (filter === "all") return true;
    if (filter === "scheduled")
      return batch.editableCount > 0 || batch.scheduledCount > 0 || batch.processingCount > 0;
    if (filter === "live")
      return (
        batch.liveCount > 0 &&
        batch.scheduledCount === 0 &&
        batch.failedCount === 0 &&
        batch.partialLiveCount === 0
      );
    if (filter === "failed") return batch.failedCount > 0;
    return true;
  });

  const counts = {
    all: batches.length,
    scheduled: batches.filter(
      (b) => b.editableCount > 0 || b.scheduledCount > 0 || b.processingCount > 0
    ).length,
    live: batches.filter(
      (b) =>
        b.liveCount > 0 &&
        b.scheduledCount === 0 &&
        b.failedCount === 0 &&
        b.partialLiveCount === 0
    ).length,
    failed: batches.filter((b) => b.failedCount > 0).length,
  };

  if (batches.length === 0) {
    return (
      <AppleCard variant="canvas" className="p-10 text-center flex flex-col items-center">
        <div className="w-12 h-12 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-500 flex items-center justify-center mb-3">
          <Layers className="w-5 h-5" />
        </div>
        <h3 className="text-[16px] font-semibold text-neutral-900 mb-1">
          No bulk scheduled batches found
        </h3>
        <p className="text-[13px] text-neutral-500 max-w-md leading-relaxed mb-5">
          When you schedule multiple videos via Batch Queue (Staggered), your full batch groups will appear here so you can edit titles, descriptions, tags, thumbnails, and reschedule timelines.
        </p>
        <Link href="/upload">
          <AppleButton>
            <UploadCloud className="w-4 h-4" />
            <span>Open Batch Upload</span>
          </AppleButton>
        </Link>
      </AppleCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Status Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: "All Batches", count: counts.all },
            { id: "scheduled", label: "Active / Scheduled", count: counts.scheduled },
            { id: "live", label: "Completed Live", count: counts.live },
            { id: "failed", label: "Has Failed", count: counts.failed },
          ] as { id: BatchFilter; label: string; count: number }[]
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setFilter(pill.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[4px] border transition-colors cursor-pointer flex items-center gap-1.5 ${
              filter === pill.id
                ? "bg-neutral-900 text-white border-neutral-900"
                : "bg-white text-neutral-600 border-neutral-200 hover:text-neutral-900 hover:border-neutral-300"
            }`}
          >
            <span>{pill.label}</span>
            <span
              className={`text-[10.5px] font-mono tabular-nums ${
                filter === pill.id ? "text-neutral-300" : "text-neutral-400"
              }`}
            >
              {pill.count}
            </span>
          </button>
        ))}
      </div>

      {filteredBatches.length === 0 ? (
        <AppleCard variant="canvas" className="p-8 text-center text-sm text-neutral-500">
          No bulk upload batches match this filter.
        </AppleCard>
      ) : (
        <div className="space-y-3">
          {filteredBatches.map((batch) => {
            const isExpanded = Boolean(expandedKeys[batch.batchKey]);
            const canEditBatch = batch.editableCount > 0;
            const canDeleteBatch =
              batch.liveTaskCount === 0 &&
              batch.scheduledTaskCount > 0 &&
              batch.inFlightTaskCount === 0;
            const editHref = `/history/batches/${encodeURIComponent(batch.batchKey)}`;

            return (
              <AppleCard
                key={batch.batchKey}
                variant="canvas"
                className="overflow-hidden hover:border-neutral-300 transition-colors"
              >
                {/* Batch Summary Header */}
                <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="min-w-0 space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-neutral-900 text-white text-[10.5px] font-semibold uppercase tracking-wide shrink-0">
                        <Layers className="w-3 h-3" />
                        <span>{batch.totalVideos} Videos</span>
                      </span>

                      <h3 className="text-[15px] font-semibold text-neutral-900 truncate max-w-full">
                        {batch.title}
                      </h3>

                      {batch.isLegacyGrouped && (
                        <span
                          title="Grouped automatically from sequential uploads to the same channels"
                          className="text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-500"
                        >
                          Grouped Batch
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-neutral-500">
                      <span className="tabular-nums">
                        Uploaded <LocalTime date={batch.createdAt} format="short" />
                      </span>

                      {batch.firstScheduledAt && batch.lastScheduledAt && (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1 text-neutral-700 bg-neutral-100 border border-neutral-200 rounded-[4px] px-1.5 py-0.5 tabular-nums">
                            <Calendar className="w-3 h-3 text-neutral-500" />
                            <LocalTime date={batch.firstScheduledAt} format="short" />
                            {batch.firstScheduledAt !== batch.lastScheduledAt && (
                              <>
                                <span>→</span>
                                <LocalTime date={batch.lastScheduledAt} format="short" />
                              </>
                            )}
                          </span>
                        </>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {batch.scheduledCount > 0 && (
                          <AppleBadge variant="warning" size="sm">
                            {batch.scheduledCount} Scheduled
                          </AppleBadge>
                        )}
                        {batch.liveCount > 0 && (
                          <AppleBadge variant="success" size="sm">
                            {batch.liveCount} Live
                          </AppleBadge>
                        )}
                        {batch.partialLiveCount > 0 && (
                          <AppleBadge variant="warning" size="sm">
                            {batch.partialLiveCount} Partial Live
                          </AppleBadge>
                        )}
                        {batch.failedCount > 0 && (
                          <AppleBadge variant="error" size="sm">
                            {batch.failedCount} Failed
                          </AppleBadge>
                        )}
                        {batch.processingCount > 0 && (
                          <AppleBadge variant="warning" size="sm">
                            {batch.processingCount} Processing
                          </AppleBadge>
                        )}
                      </div>
                    </div>

                    {/* Target Channels Row */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {batch.channels.map((ch) => (
                        <span
                          key={ch.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-white border border-neutral-200 text-[11px] text-neutral-700"
                        >
                          <ChannelAvatar
                            src={ch.avatarUrl}
                            alt={ch.name}
                            platform={ch.platform}
                            channelId={ch.id}
                            className="w-4 h-4 rounded-full"
                            iconClassName="w-2.5 h-2.5"
                          />
                          <span className="truncate max-w-[140px]">{ch.name}</span>
                          <PlatformIcon platform={ch.platform} variant="brand" className="w-3 h-3" />
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-neutral-100">
                    <button
                      type="button"
                      onClick={() => toggleExpand(batch.batchKey)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[4px] border border-neutral-200 bg-white text-xs font-medium text-neutral-600 hover:text-neutral-900 hover:bg-neutral-50 transition-colors cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Hide Videos</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Show {batch.totalVideos}</span>
                        </>
                      )}
                    </button>

                    <Link href={editHref}>
                      <AppleButton
                        variant={canEditBatch ? "primary" : "secondary"}
                        size="sm"
                      >
                        {canEditBatch ? (
                          <>
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit & Reschedule</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Batch</span>
                          </>
                        )}
                      </AppleButton>
                    </Link>

                    {canDeleteBatch && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(batch)}
                        title="Delete scheduled batch"
                        aria-label={`Delete batch ${batch.title}`}
                        className="p-2 rounded-[4px] border border-neutral-200 bg-white text-neutral-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded Item Preview */}
                {isExpanded && (
                  <div className="border-t border-neutral-200 bg-neutral-50/60 divide-y divide-neutral-200/70">
                    {batch.items.map((item, idx) => (
                      <div
                        key={item.draftId}
                        className="px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="font-mono text-[11px] text-neutral-400 mt-0.5 shrink-0 w-6">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <p className="text-[13px] font-medium text-neutral-900 truncate">
                              {item.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                              {item.scheduledPublishAt && (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3 h-3" />
                                  <span>{item.status === "live" ? "Live at" : "Scheduled"}:</span>
                                  <LocalTime date={item.scheduledPublishAt} format="short" />
                                </span>
                              )}
                              <div className="flex flex-wrap items-center gap-1">
                                {item.tasks.map((task) => (
                                  <span
                                    key={task.taskId}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border text-[10px] font-medium ${
                                      task.isLive
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        : task.status === "failed"
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : "bg-amber-50 text-amber-800 border-amber-200"
                                    }`}
                                  >
                                    <PlatformIcon platform={task.platform} variant="brand" className="w-2.5 h-2.5" />
                                    <span className="truncate max-w-[90px]">{task.channelName}</span>
                                    {task.isLive && <span>• Live</span>}
                                    {task.status === "failed" && <span>• Failed</span>}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-8 md:pl-0">
                          {renderItemBadge(item)}

                          {item.tasks.map((task) => {
                            if (task.status === "failed") {
                              return (
                                <Link
                                  key={`err-${task.taskId}`}
                                  href={buildFeedbackErrorUrl({
                                    taskId: task.taskId,
                                    platform: task.platform,
                                    channelName: task.channelName,
                                    videoTitle: item.title,
                                    errorCode: task.errorCode,
                                    errorStage: task.errorStage,
                                    errorMessage: task.errorMessage,
                                    route: "/history/batches",
                                  })}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:underline"
                                >
                                  <Bug className="w-3 h-3" />
                                  <span>Report</span>
                                </Link>
                              );
                            }
                            if (task.isLive && task.platformVideoUrl) {
                              return (
                                <a
                                  key={`watch-${task.taskId}`}
                                  href={task.platformVideoUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-700 hover:text-neutral-900 hover:underline"
                                >
                                  <span>{task.platform === "youtube" ? "YT" : task.platform === "facebook" ? "FB" : "IG"}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              );
                            }
                            return null;
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </AppleCard>
            );
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteBatch()}
        isLoading={isDeleting}
        variant="danger"
        title="Delete Scheduled Batch?"
        requireConfirmText="delete"
        description={
          deleteTarget
            ? `This will cancel ${deleteTarget.scheduledTaskCount} unposted scheduled drop${
                deleteTarget.scheduledTaskCount === 1 ? "" : "s"
              }, delete scheduled videos from YouTube/Facebook, remove queued Instagram files from storage, and clear this batch from Bulk Scheduled and Calendar.`
            : ""
        }
        confirmLabel="Delete Batch"
        details={
          deleteTarget
            ? [
                { label: "Batch", value: deleteTarget.title },
                { label: "Videos in Batch", value: `${deleteTarget.totalVideos}` },
                {
                  label: "Scheduled to Cancel",
                  value: `${deleteTarget.scheduledTaskCount} task${
                    deleteTarget.scheduledTaskCount === 1 ? "" : "s"
                  }`,
                },
                ...(deleteTarget.failedTaskCount > 0
                  ? [
                      {
                        label: "Failed (Kept in History)",
                        value: `${deleteTarget.failedTaskCount} task${
                          deleteTarget.failedTaskCount === 1 ? "" : "s"
                        }`,
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
    </div>
  );
}
