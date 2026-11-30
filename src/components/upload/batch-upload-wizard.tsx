"use client";

import React, { useState, useRef, useEffect } from "react";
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
import {
  STAGGER_OPTIONS,
  STAGGER_INTERVAL_HOURS,
  calculateStaggeredDates,
  type StaggerIntervalPreset,
} from "@/lib/calendar/staggered-scheduler";
import {
  saveBatchVideoDrafts,
  cancelBatchDraftsAction,
  type BatchDraftItem,
} from "@/app/actions/batch";
import { getScheduleBounds } from "@/lib/utils/schedule-bounds";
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
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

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

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Handle Multi-File Selection
  const handleFilesAdded = (newFiles: FileList | File[]) => {
    const validFiles = Array.from(newFiles).filter((f) => f.type.startsWith("video/"));
    if (validFiles.length === 0) return;

    const baseDate = new Date(startDateTime || Date.now());
    const intervalHours = STAGGER_INTERVAL_HOURS[intervalPreset] || 24;

    const existingCount = queue.length;
    const newItems: BatchQueueItem[] = validFiles.map((file, idx) => {
      const cleanTitle = file.name
        .replace(/\.[^/.]+$/, "")
        .replace(/[-_]/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());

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

  // Submit batch queue after confirmation
  const handleSubmitBatch = async () => {
    if (queue.length === 0) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    const batchDrafts: BatchDraftItem[] = queue.map((item) => ({
      title: item.title,
      scheduledPublishAt: item.scheduledAt,
      originalFilename: item.file.name,
      fileSizeBytes: item.file.size,
      privacyStatus: "private", // Safe default for scheduled queue
    }));

    const queuedSnapshot = queue;
    const res = await saveBatchVideoDrafts(batchDrafts);
    setIsSubmitting(false);
    setIsConfirmOpen(false);

    if (res.success) {
      setSuccessMessage(
        `Successfully queued ${res.count} videos into your Content Calendar!`
      );
      setQueue([]);

      if (res.draftIds.length > 0) {
        showScheduledUndoToast({
          title: `Queued ${res.count} ${res.count === 1 ? "video" : "videos"} into Calendar`,
          description: "Click Undo within 10s to cancel these scheduled drops.",
          onUndo: async () => {
            if (redirectTimerRef.current) {
              clearTimeout(redirectTimerRef.current);
              redirectTimerRef.current = null;
            }
            const undoRes = await cancelBatchDraftsAction(res.draftIds);
            if (undoRes.success) {
              setQueue(queuedSnapshot);
              setSuccessMessage(null);
              router.refresh();
              return {
                ok: true,
                undoneMessage: `Removed ${undoRes.deletedCount} queued ${
                  undoRes.deletedCount === 1 ? "video" : "videos"
                } from Calendar.`,
              };
            }
            return {
              ok: false,
              error: undoRes.error || "Failed to undo batch queue.",
            };
          },
        });
      } else {
        toast.success(`Queued ${res.count} videos into Content Calendar.`);
      }

      redirectTimerRef.current = setTimeout(() => {
        redirectTimerRef.current = null;
        router.push("/calendar");
      }, 1500);
    } else {
      toast.error(res.error || "Failed to schedule batch queue.");
      setErrorMessage(res.error || "Failed to schedule batch queue.");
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

          {/* Queue Item Cards (Smooth Drag & Drop Reorder + Manual Time Edit) */}
          {queue.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-[14.5px] font-semibold text-neutral-900 flex items-center justify-between gap-2">
                <span className="tabular-nums">3. Review Queue ({queue.length})</span>
                <span className="text-xs text-neutral-500 font-normal">
                  Drag handle to reorder &bull; Pencil to edit release time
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
                    minAttr={minAttr}
                    maxAttr={maxAttr}
                    hasFacebookLimit={hasFacebookLimit}
                    onTitleChange={handleTitleChange}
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
    </div>
  );
};
