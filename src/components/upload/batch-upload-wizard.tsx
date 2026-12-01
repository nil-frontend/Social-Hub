"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Reorder } from "motion/react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { showScheduledUndoToast } from "@/components/ui/undo-toast";
import {
  SortableBatchItem,
  type BatchQueueItem,
} from "@/components/upload/sortable-batch-item";
import { BatchDefaultsPanel } from "@/components/upload/batch-defaults-panel";
import { BatchPasteTitlesModal } from "@/components/upload/batch-paste-titles-modal";
import {
  BatchDispatchModal,
  type BatchItemDispatchStatus,
} from "@/components/upload/batch-dispatch-modal";
import {
  DEFAULT_BATCH_CONFIG,
  cleanVideoFilename,
  renderBatchTokens,
  resolveBatchItemMetadata,
  type BatchDefaultsConfig,
} from "@/lib/batch/metadata-templates";
import {
  STAGGER_OPTIONS,
  STAGGER_INTERVAL_HOURS,
  calculateStaggeredDates,
  type StaggerIntervalPreset,
} from "@/lib/calendar/staggered-scheduler";
import { cancelBatchDraftsAction } from "@/app/actions/batch";
import { saveVideoDraft } from "@/app/actions/drafts";
import { generateBatchMetadataAction } from "@/app/actions/ai";
import {
  dispatchMultiChannelUpload,
  type ChannelUploadProgress,
} from "@/lib/youtube/dispatcher";
import { getScheduleBounds } from "@/lib/utils/schedule-bounds";
import { SUPABASE_FREE_FILE_LIMIT_BYTES } from "@/lib/storage/hosted-url";
import type { SocialPlatform } from "@/lib/validation/video-preflight";
import type { SocialAccount } from "@/types/database";
import {
  UploadCloud,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Layers,
  ArrowRight,
  Tv,
  Share2,
  Instagram,
  Check,
} from "lucide-react";

interface BatchUploadWizardProps {
  channels: SocialAccount[];
}

export const BatchUploadWizard: React.FC<BatchUploadWizardProps> = ({ channels }) => {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [queue, setQueue] = useState<BatchQueueItem[]>([]);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(
    channels.filter((c) => c.is_active).map((c) => c.id)
  );

  const selectedPlatforms = Array.from(
    new Set(
      channels
        .filter((c) => selectedChannelIds.includes(c.id))
        .map((c) => c.platform as SocialPlatform)
    )
  );
  const { minAttr, maxAttr, hasFacebookLimit } = getScheduleBounds(selectedPlatforms);

  // Staggering State
  const getDefaultStartDate = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  const [startDateTime, setStartDateTime] = useState(getDefaultStartDate());
  const [intervalPreset, setIntervalPreset] = useState<StaggerIntervalPreset>("24h");
  const [batchDefaults, setBatchDefaults] = useState<BatchDefaultsConfig>(DEFAULT_BATCH_CONFIG);
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [dispatchItemsStatus, setDispatchItemsStatus] = useState<BatchItemDispatchStatus[]>([]);
  const [dispatchCurrentIndex, setDispatchCurrentIndex] = useState(0);
  const [isDispatchFinished, setIsDispatchFinished] = useState(false);
  const [isStoppingDispatch, setIsStoppingDispatch] = useState(false);
  const stopRequestedRef = useRef(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasInstagramSelected = selectedPlatforms.includes("instagram");

  // Handle Multi-File Selection
  const handleFilesAdded = (newFiles: FileList | File[]) => {
    const validFiles = Array.from(newFiles).filter((f) => f.type.startsWith("video/"));
    if (validFiles.length === 0) return;

    const baseDate = new Date(startDateTime || Date.now());
    const intervalHours = STAGGER_INTERVAL_HOURS[intervalPreset] || 24;

    const existingCount = queue.length;
    const newItems: BatchQueueItem[] = validFiles.map((file, idx) => {
      const cleanTitle = cleanVideoFilename(file.name);

      const scheduledMs =
        baseDate.getTime() + (existingCount + idx) * intervalHours * 3600 * 1000;

      return {
        id: `${file.name}-${Date.now()}-${idx}`,
        file,
        title: cleanTitle,
        scheduledAt: new Date(scheduledMs).toISOString(),
      };
    });

    setQueue((prev) => [...prev, ...newItems].slice(0, 15)); // Limit to max 15 per batch
  };

  // Auto-recalculate stagger slots for non-custom items whenever order or size changes
  const recalculateStaggerSlots = (items: BatchQueueItem[]): BatchQueueItem[] => {
    if (items.length === 0) return items;
    const baseDate = new Date(startDateTime || Date.now());
    if (isNaN(baseDate.getTime())) return items;

    const intervalHours = STAGGER_INTERVAL_HOURS[intervalPreset] || 24;
    const staggeredDates = calculateStaggeredDates(baseDate, intervalHours, items.length);

    return items.map((item, idx) =>
      item.isCustomTime
        ? item
        : {
            ...item,
            scheduledAt: staggeredDates[idx],
          }
    );
  };

  const handleReorder = (newOrder: BatchQueueItem[]) => {
    setQueue(recalculateStaggerSlots(newOrder));
  };

  const handleRemoveItem = (id: string) => {
    setQueue((prev) => recalculateStaggerSlots(prev.filter((item) => item.id !== id)));
  };

  const handleTitleChange = (id: string, newTitle: string) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title: newTitle } : item))
    );
  };

  const handleDetailsChange = (
    id: string,
    patch: Partial<
      Pick<BatchQueueItem, "hook" | "customDescription" | "customTags" | "hostedVideoUrl">
    >
  ) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleCleanAllFilenames = () => {
    setQueue((prev) =>
      prev.map((item) => ({ ...item, title: cleanVideoFilename(item.file.name) }))
    );
    toast.success("Cleaned filenames across queue.");
  };

  const handleApplyTitlePattern = (pattern: string) => {
    if (!pattern.trim()) return;
    setQueue((prev) =>
      prev.map((item, idx) => ({
        ...item,
        title: renderBatchTokens(pattern, {
          title: item.title,
          index: idx,
          scheduledAt: item.scheduledAt,
          filename: item.file.name,
          hook: item.hook,
        }).slice(0, 100),
      }))
    );
    toast.success("Applied title pattern to queue.");
  };

  const handleApplyPastedLines = (entries: { title: string; hook?: string }[]) => {
    setQueue((prev) =>
      prev.map((item, idx) => {
        const entry = entries[idx];
        if (!entry) return item;
        return {
          ...item,
          title: entry.title.slice(0, 100),
          hook: entry.hook !== undefined ? entry.hook : item.hook,
        };
      })
    );
    toast.success(`Updated ${Math.min(entries.length, queue.length)} queued titles.`);
  };

  const handleRunAIPolish = async (
    topicContext: string,
    tone: "viral" | "educational" | "storytelling"
  ) => {
    if (!topicContext.trim()) {
      toast.error("Enter a brief series or topic context first.");
      return;
    }
    setIsGeneratingAI(true);
    const res = await generateBatchMetadataAction({
      topicContext,
      tone,
      items: queue.map((q) => ({
        id: q.id,
        filename: q.file.name,
        currentTitle: q.title,
      })),
    });
    setIsGeneratingAI(false);

    if (!res.success || !res.data) {
      toast.error(res.error || "Failed to generate batch metadata.");
      return;
    }

    const byId = new Map(res.data.items.map((item) => [item.id, item]));
    setQueue((prev) =>
      prev.map((item) => {
        const generated = byId.get(item.id);
        if (!generated) return item;
        return {
          ...item,
          title: generated.title || item.title,
          hook: generated.hook || item.hook,
          customTags: generated.tags.length > 0 ? generated.tags : item.customTags,
        };
      })
    );

    if (res.data.sharedTags.length > 0) {
      setBatchDefaults((prev) => {
        const merged = Array.from(new Set([...prev.defaultTags, ...res.data!.sharedTags]));
        return { ...prev, defaultTags: merged };
      });
    }

    toast.success("AI polished titles, hooks, and tags across queue.");
  };

  const handleTimeConfirm = (id: string, isoString: string) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, scheduledAt: isoString, isCustomTime: true } : item
      )
    );
  };

  // Recalculate all Staggered Schedules (resets custom times cleanly)
  const handleApplyStagger = () => {
    if (queue.length === 0) return;

    const baseDate = new Date(startDateTime);
    if (isNaN(baseDate.getTime())) {
      setErrorMessage("Please select a valid start date & time.");
      return;
    }

    const intervalHours = STAGGER_INTERVAL_HOURS[intervalPreset] || 24;
    const staggeredDates = calculateStaggeredDates(baseDate, intervalHours, queue.length);

    setQueue((prev) =>
      prev.map((item, idx) => ({
        ...item,
        scheduledAt: staggeredDates[idx],
        isCustomTime: false,
      }))
    );

    toast.success("Stagger schedule applied across queue.");
    setErrorMessage(null);
  };

  // Channel toggling
  const toggleChannel = (id: string) => {
    setSelectedChannelIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  // Validate before opening confirmation modal
  const handleOpenBatchConfirm = () => {
    if (queue.length === 0) return;
    if (selectedChannelIds.length === 0) {
      setErrorMessage("Please select at least one connected channel for this batch.");
      return;
    }

    if (hasFacebookLimit) {
      const now = Date.now();
      const invalidItem = queue.find((item) => {
        const ms = new Date(item.scheduledAt).getTime();
        return ms - now < 10 * 60 * 1000 || ms - now > 30 * 24 * 60 * 60 * 1000;
      });
      if (invalidItem) {
        const msg = `Facebook scheduling requires every item (e.g. "${invalidItem.title}") to be between 10 minutes and 30 days ahead.`;
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
    }

    setErrorMessage(null);
    setIsConfirmOpen(true);
  };

  // Sequential real dispatch (Option A): uploads Instagram -> scheduled-videos Storage (+ pg_cron)
  // and YouTube/Facebook -> native platform schedulers, saving real publish_tasks per channel.
  const handleSubmitBatch = async () => {
    if (queue.length === 0 || selectedChannelIds.length === 0) return;

    const targetChannels = channels.filter((c) => selectedChannelIds.includes(c.id));
    if (targetChannels.length === 0) return;

    const initialStatuses: BatchItemDispatchStatus[] = queue.map((item) => ({
      itemId: item.id,
      title: item.title,
      scheduledAt: item.scheduledAt,
      status: "queued",
      channelMap: {},
    }));

    stopRequestedRef.current = false;
    setIsStoppingDispatch(false);
    setIsDispatchFinished(false);
    setDispatchCurrentIndex(0);
    setDispatchItemsStatus(initialStatuses);
    setIsConfirmOpen(false);
    setIsDispatchModalOpen(true);
    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const succeededDraftIds: string[] = [];
    const succeededItemIds = new Set<string>();

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (stopRequestedRef.current) {
        setDispatchItemsStatus((prev) =>
          prev.map((row, idx) => (idx >= i ? { ...row, status: "skipped" } : row))
        );
        break;
      }

      setDispatchCurrentIndex(i);
      setDispatchItemsStatus((prev) =>
        prev.map((row, idx) => (idx === i ? { ...row, status: "uploading" } : row))
      );

      const resolved = resolveBatchItemMetadata(item, i, batchDefaults);

      try {
        const draftRes = await saveVideoDraft({
          title: resolved.title,
          description: resolved.description,
          tags: resolved.tags,
          category_id: resolved.categoryId,
          privacy_status: resolved.privacyStatus,
          made_for_kids: false,
          scheduled_publish_at: item.scheduledAt,
          original_filename: item.file.name,
          file_size_bytes: item.file.size,
        });

        if (!draftRes.draftId) {
          throw new Error(draftRes.error || "Failed to create draft row.");
        }

        let latestMap: Record<string, ChannelUploadProgress> = {};
        await dispatchMultiChannelUpload({
          videoFile: item.file,
          targetChannels,
          metadata: {
            title: resolved.title,
            description: resolved.description,
            tags: resolved.tags,
            categoryId: resolved.categoryId,
            privacyStatus: resolved.privacyStatus,
            madeForKids: false,
            scheduledPublishAt: item.scheduledAt,
            hostedVideoUrl: item.hostedVideoUrl || null,
            draftId: draftRes.draftId,
          },
          onProgress: (newMap) => {
            latestMap = newMap;
            setDispatchItemsStatus((prev) =>
              prev.map((row, idx) =>
                idx === i ? { ...row, channelMap: newMap } : row
              )
            );
          },
        });

        const chResults = Object.values(latestMap);
        const okCount = chResults.filter(
          (c) => c.status === "scheduled" || c.status === "published"
        ).length;
        const failCount = chResults.filter((c) => c.status === "failed").length;

        if (okCount > 0) {
          succeededDraftIds.push(draftRes.draftId);
          succeededItemIds.add(item.id);
        }

        const firstErr = chResults.find((c) => c.status === "failed")?.error;
        const finalStatus: BatchItemDispatchStatus["status"] =
          okCount === 0 ? "failed" : failCount > 0 ? "partial" : "done";

        setDispatchItemsStatus((prev) =>
          prev.map((row, idx) =>
            idx === i
              ? {
                  ...row,
                  status: finalStatus,
                  channelMap: latestMap,
                  error: firstErr,
                }
              : row
          )
        );
      } catch (err: any) {
        setDispatchItemsStatus((prev) =>
          prev.map((row, idx) =>
            idx === i
              ? {
                  ...row,
                  status: "failed",
                  error: err?.message || "Upload failed",
                }
              : row
          )
        );
      }
    }

    setIsSubmitting(false);
    setIsDispatchFinished(true);

    if (succeededItemIds.size > 0) {
      setQueue((prev) => prev.filter((item) => !succeededItemIds.has(item.id)));
      setSuccessMessage(
        `Scheduled ${succeededItemIds.size} of ${queue.length} videos across ${targetChannels.length} channel${
          targetChannels.length !== 1 ? "s" : ""
        }.`
      );
      router.refresh();

      showScheduledUndoToast({
        title: `Scheduled ${succeededItemIds.size} ${
          succeededItemIds.size === 1 ? "video" : "videos"
        } to Calendar`,
        description: "Click Undo within 10s to cancel uploads & storage files.",
        onUndo: async () => {
          const undoRes = await cancelBatchDraftsAction(succeededDraftIds);
          if (undoRes.success) {
            setSuccessMessage(null);
            setIsDispatchModalOpen(false);
            router.refresh();
            return {
              ok: true,
              undoneMessage: `Cancelled ${undoRes.deletedCount} scheduled drop${
                undoRes.deletedCount !== 1 ? "s" : ""
              }.`,
              warning: undoRes.warning,
            };
          }
          return {
            ok: false,
            error: undoRes.error || "Failed to undo batch schedule.",
          };
        },
      });
    } else {
      toast.error("No videos were scheduled. Review the error messages.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-apple-ink">
            Batch Video Queue & Staggered Drops
          </h2>
          <p className="text-[14px] text-apple-ink-muted">
            Drop multiple videos at once and automatically stagger release dates across consecutive days.
          </p>
        </div>

        <Link href="/calendar">
          <AppleButton variant="secondary" size="sm">
            <Calendar className="w-3.5 h-3.5 mr-1" />
            <span>View Calendar</span>
          </AppleButton>
        </Link>
      </div>

      {/* Success Notification */}
      {successMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
          >
            <span>Open Calendar</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      )}

      {/* Error Callout */}
      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left 2 Cols: Multi-file Dropzone & Batch Item List */}
        <div className="lg:col-span-2 space-y-6">
          {/* Multi-file Dropzone */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-apple-ink">
                1. Select Videos ({queue.length} added)
              </h3>
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files) handleFilesAdded(e.dataTransfer.files);
              }}
              className="border-2 border-dashed border-apple-hairline hover:border-apple-blue/50 rounded-2xl p-8 text-center bg-apple-canvas hover:bg-apple-parchment/30 transition-all cursor-pointer group shadow-2xs"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleFilesAdded(e.target.files);
                }}
              />

              <div className="w-12 h-12 rounded-2xl bg-apple-blue/10 text-apple-blue flex items-center justify-center mx-auto mb-3 group-hover:scale-105 transition-transform">
                <UploadCloud className="w-6 h-6" />
              </div>
              <p className="text-[14px] font-semibold text-apple-ink">
                Click or drag & drop multiple video files
              </p>
              <p className="text-xs text-apple-ink-muted mt-1">
                Upload up to 15 MP4, MOV, or WebM clips for batch distribution
              </p>
            </div>
          </section>

          {/* Staggered Scheduling Configuration Box */}
          {queue.length > 0 && (
            <section className="space-y-3 p-5 rounded-2xl bg-apple-canvas border border-apple-hairline shadow-apple-soft">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-apple-ink-muted" />
                  <span>2. Auto-Stagger Release Timeline</span>
                </h3>
                <span className="text-[11px] text-apple-ink-muted">
                  Formula: T + i × Δt
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-apple-ink">
                    First Video Release Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    min={minAttr}
                    max={maxAttr}
                    value={startDateTime}
                    onChange={(e) => setStartDateTime(e.target.value)}
                    className="w-full bg-white text-neutral-900 text-[13px] border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900 font-medium tabular-nums"
                  />
                  {hasFacebookLimit && (
                    <p className="text-[11px] text-neutral-500">
                      Facebook Pages restrict schedules between 10 minutes and 30 days ahead.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-apple-ink">
                    Stagger Interval Frequency
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {STAGGER_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIntervalPreset(opt.id)}
                        className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-all text-center cursor-pointer ${
                          intervalPreset === opt.id
                            ? "bg-apple-ink text-white border-apple-ink shadow-2xs"
                            : "bg-apple-parchment/60 text-apple-ink-muted border-apple-hairline hover:text-apple-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <AppleButton
                  variant="secondary"
                  size="sm"
                  onClick={handleApplyStagger}
                  className="bg-apple-canvas"
                >
                  <Layers className="w-3.5 h-3.5 mr-1" />
                  <span>Apply Stagger to {queue.length} Videos</span>
                </AppleButton>
              </div>
            </section>
          )}

          {/* Batch Defaults, AI Polish & Templates */}
          {queue.length > 0 && (
            <BatchDefaultsPanel
              defaults={batchDefaults}
              onChange={setBatchDefaults}
              queueCount={queue.length}
              isGeneratingAI={isGeneratingAI}
              onRunAIPolish={handleRunAIPolish}
              onOpenPasteTitles={() => setIsPasteModalOpen(true)}
              onApplyTitlePattern={handleApplyTitlePattern}
              onCleanAllFilenames={handleCleanAllFilenames}
            />
          )}

          {/* Queue Item Cards (Smooth Drag & Drop Reorder + Manual Time Edit) */}
          {queue.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-[14.5px] font-semibold text-neutral-900 flex items-center justify-between gap-2">
                <span className="tabular-nums">3. Review Queue ({queue.length})</span>
                <span className="text-xs text-neutral-500 font-normal">
                  Slider icon for hook/desc/tags &bull; Pencil for time &bull; Drag handle to reorder
                </span>
              </h3>

              <Reorder.Group
                axis="y"
                values={queue}
                onReorder={handleReorder}
                className="space-y-2"
              >
                {queue.map((item, idx) => (
                  <SortableBatchItem
                    key={item.id}
                    item={item}
                    index={idx}
                    defaults={batchDefaults}
                    minAttr={minAttr}
                    maxAttr={maxAttr}
                    hasFacebookLimit={hasFacebookLimit}
                    hasInstagramSelected={hasInstagramSelected}
                    onTitleChange={handleTitleChange}
                    onDetailsChange={handleDetailsChange}
                    onTimeConfirm={handleTimeConfirm}
                    onRemove={handleRemoveItem}
                  />
                ))}
              </Reorder.Group>
            </section>
          )}
        </div>

        {/* Right Col: Channel Destination & Submit Summary */}
        <div className="space-y-6">
          <AppleCard variant="canvas" className="p-6 space-y-5 shadow-apple-soft">
            <h3 className="text-[15px] font-semibold text-apple-ink flex items-center justify-between">
              <span>Target Channels</span>
              <span className="text-xs text-apple-ink-muted font-normal">
                {selectedChannelIds.length} active
              </span>
            </h3>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
              {channels.map((channel) => {
                const isSelected = selectedChannelIds.includes(channel.id);
                return (
                  <div
                    key={channel.id}
                    onClick={() => toggleChannel(channel.id)}
                    className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                      isSelected
                        ? "bg-apple-parchment border-apple-ink/20"
                        : "bg-apple-canvas border-apple-hairline opacity-60"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {channel.platform === "youtube" ? (
                        <Tv className="w-4 h-4 text-red-600 shrink-0" />
                      ) : channel.platform === "facebook" ? (
                        <Share2 className="w-4 h-4 text-blue-600 shrink-0" />
                      ) : (
                        <Instagram className="w-4 h-4 text-pink-600 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-apple-ink truncate">
                        {channel.account_name}
                      </span>
                    </div>

                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                        isSelected
                          ? "bg-apple-blue text-white"
                          : "border border-apple-hairline"
                      }`}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Summary details */}
            <div className="p-3.5 rounded-xl bg-apple-parchment/60 border border-apple-hairline space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-apple-ink-muted">Total Videos:</span>
                <span className="font-semibold text-apple-ink">{queue.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-apple-ink-muted">Release Cadence:</span>
                <span className="font-semibold text-apple-ink capitalize">
                  {intervalPreset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-apple-ink-muted">Target Channels:</span>
                <span className="font-semibold text-apple-ink">
                  {selectedChannelIds.length} destination
                  {selectedChannelIds.length !== 1 ? "s" : ""}
                </span>
              </div>
            </div>

            <AppleButton
              size="lg"
              className="w-full shadow-apple-soft"
              disabled={queue.length === 0 || selectedChannelIds.length === 0 || isSubmitting}
              isLoading={isSubmitting}
              onClick={handleOpenBatchConfirm}
            >
              <Calendar className="w-4 h-4 mr-1.5" />
              <span>
                {isSubmitting
                  ? "Queuing Batch..."
                  : `Schedule ${queue.length} Video${queue.length !== 1 ? "s" : ""}`}
              </span>
            </AppleButton>
          </AppleCard>
        </div>
      </div>

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleSubmitBatch}
        isLoading={isSubmitting}
        title="Confirm Batch Schedule"
        description={`You are about to queue ${queue.length} video${
          queue.length !== 1 ? "s" : ""
        } onto your Content Calendar.`}
        confirmLabel={`Confirm & Schedule (${queue.length})`}
        warningTitle={
          hasInstagramSelected &&
          queue.some((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
            ? "Instagram > 50 MB Videos Missing Hosted URL"
            : undefined
        }
        warningMessage={
          hasInstagramSelected &&
          queue.some((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
            ? "Upload and verify a Hosted Video URL (Google Drive / Dropbox / CDN) inside the slider drawer for these files, otherwise they will NOT be scheduled on Instagram:"
            : undefined
        }
        warningItems={
          hasInstagramSelected
            ? queue
                .filter((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
                .map((q) => `${q.file.name} (${(q.file.size / (1024 * 1024)).toFixed(1)} MB)`)
            : []
        }
        details={[
          { label: "Total Videos", value: `${queue.length}` },
          {
            label: "Target Channels",
            value: `${selectedChannelIds.length} channel${
              selectedChannelIds.length !== 1 ? "s" : ""
            }`,
          },
          {
            label: "First Release",
            value: queue[0]
              ? new Date(queue[0].scheduledAt).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "-",
          },
          {
            label: "Last Release",
            value: queue[queue.length - 1]
              ? new Date(queue[queue.length - 1].scheduledAt).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "-",
          },
        ]}
      />

      <BatchPasteTitlesModal
        isOpen={isPasteModalOpen}
        queueCount={queue.length}
        onClose={() => setIsPasteModalOpen(false)}
        onApplyLines={handleApplyPastedLines}
      />

      <BatchDispatchModal
        isOpen={isDispatchModalOpen}
        itemsStatus={dispatchItemsStatus}
        currentIndex={dispatchCurrentIndex}
        isFinished={isDispatchFinished}
        isStopping={isStoppingDispatch}
        onStopRemaining={() => {
          stopRequestedRef.current = true;
          setIsStoppingDispatch(true);
        }}
        onClose={() => setIsDispatchModalOpen(false)}
      />
    </div>
  );
};
