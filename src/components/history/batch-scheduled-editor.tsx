"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { TagInput } from "@/components/upload/tag-input";
import { ThumbnailPicker } from "@/components/upload/thumbnail-picker";
import { ScheduleRulesPopover } from "@/components/upload/schedule-rules-popover";
import {
  cancelBatchItemAction,
  deleteBatchAction,
  rescheduleBatchItemsAction,
  updateScheduledVideoMetadataAction,
} from "@/app/actions/batch-scheduled";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import {
  STAGGER_INTERVAL_HOURS,
  STAGGER_OPTIONS,
  type StaggerIntervalPreset,
} from "@/lib/calendar/staggered-scheduler";
import {
  getScheduleBounds,
  validateScheduleTimestamp,
} from "@/lib/utils/schedule-bounds";
import {
  buildFeedbackErrorUrl,
  getUploadErrorHint,
} from "@/lib/utils/error-hints";
import type { ScheduledBatchGroup, ScheduledBatchItem } from "@/types/batch-scheduled";
import type { Platform } from "@/types/database";
import {
  ArrowLeft,
  Clock,
  CheckCircle2,
  AlertCircle,
  Lock,
  Save,
  Trash2,
  ExternalLink,
  Bug,
  Layers,
  Loader2,
  Image as ImageIcon,
} from "lucide-react";

interface ItemDraftState {
  title: string;
  description: string;
  tags: string[];
  scheduledLocal: string;
  thumbnailFile: File | null;
}

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function buildInitialDraftMap(items: ScheduledBatchItem[]): Record<string, ItemDraftState> {
  const map: Record<string, ItemDraftState> = {};
  for (const item of items) {
    map[item.draftId] = {
      title: item.title,
      description: item.description,
      tags: [...item.tags],
      scheduledLocal: toLocalDateTimeInput(item.scheduledPublishAt),
      thumbnailFile: null,
    };
  }
  return map;
}

interface BatchScheduledEditorProps {
  initialBatch: ScheduledBatchGroup;
}

export function BatchScheduledEditor({ initialBatch }: BatchScheduledEditorProps) {
  const router = useRouter();
  const [batch, setBatch] = useState<ScheduledBatchGroup>(initialBatch);
  const [drafts, setDrafts] = useState<Record<string, ItemDraftState>>(() =>
    buildInitialDraftMap(initialBatch.items)
  );
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [isApplyingTimeline, setIsApplyingTimeline] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ScheduledBatchItem | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isDeleteBatchOpen, setIsDeleteBatchOpen] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const [itemFeedback, setItemFeedback] = useState<
    Record<string, { type: "success" | "warning" | "error"; message: string }>
  >({});
  const prevBatchRef = useRef<ScheduledBatchGroup>(initialBatch);

  // Sync fresh server props on refresh without clobbering unsaved edits on sibling videos
  useEffect(() => {
    const prevBatch = prevBatchRef.current;
    prevBatchRef.current = initialBatch;
    setDrafts((prevDrafts) => {
      const next = { ...prevDrafts };
      for (const nextItem of initialBatch.items) {
        const prevItem = prevBatch.items.find((i) => i.draftId === nextItem.draftId);
        const curState = prevDrafts[nextItem.draftId];
        if (!curState || !prevItem) {
          next[nextItem.draftId] = {
            title: nextItem.title,
            description: nextItem.description,
            tags: [...nextItem.tags],
            scheduledLocal: toLocalDateTimeInput(nextItem.scheduledPublishAt),
            thumbnailFile: null,
          };
          continue;
        }
        const wasMetaDirty =
          curState.title.trim() !== prevItem.title.trim() ||
          curState.description !== prevItem.description ||
          !areStringArraysEqual(curState.tags, prevItem.tags);
        const wasTimeDirty =
          Boolean(curState.scheduledLocal) &&
          curState.scheduledLocal !== toLocalDateTimeInput(prevItem.scheduledPublishAt);
        const serverItemChanged =
          prevItem.title !== nextItem.title ||
          prevItem.description !== nextItem.description ||
          !areStringArraysEqual(prevItem.tags, nextItem.tags) ||
          prevItem.scheduledPublishAt !== nextItem.scheduledPublishAt;

        if (serverItemChanged || (!wasMetaDirty && !wasTimeDirty && !curState.thumbnailFile)) {
          next[nextItem.draftId] = {
            title: nextItem.title,
            description: nextItem.description,
            tags: [...nextItem.tags],
            scheduledLocal: toLocalDateTimeInput(nextItem.scheduledPublishAt),
            thumbnailFile: curState.thumbnailFile,
          };
        }
      }
      return next;
    });
    setBatch(initialBatch);
  }, [initialBatch]);

  const editableItems = useMemo(
    () => batch.items.filter((i) => i.isEditable),
    [batch.items]
  );
  const reschedulableItems = useMemo(
    () => batch.items.filter((i) => i.canReschedule),
    [batch.items]
  );

  const batchEditablePlatforms = useMemo(() => {
    const set = new Set<Platform>();
    for (const item of editableItems) {
      for (const task of item.tasks) {
        if (!task.isLive && !task.isInFlight) set.add(task.platform);
      }
    }
    return Array.from(set);
  }, [editableItems]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const bounds = getScheduleBounds(
    batchEditablePlatforms.length > 0 ? batchEditablePlatforms : ["youtube"],
    nowMs
  );

  const [staggerStart, setStaggerStart] = useState<string>(() => {
    const first = initialBatch.items.find((i) => i.canReschedule);
    return first?.scheduledPublishAt
      ? toLocalDateTimeInput(first.scheduledPublishAt)
      : bounds.minAttr;
  });
  const [staggerPreset, setStaggerPreset] = useState<StaggerIntervalPreset>("24h");

  const isMetadataDirty = (item: ScheduledBatchItem): boolean => {
    const state = drafts[item.draftId];
    if (!state) return false;
    return (
      state.title.trim() !== item.title.trim() ||
      state.description !== item.description ||
      !areStringArraysEqual(state.tags, item.tags)
    );
  };

  const isTimeDirty = (item: ScheduledBatchItem): boolean => {
    const state = drafts[item.draftId];
    if (!state || !item.canReschedule) return false;
    const origLocal = toLocalDateTimeInput(item.scheduledPublishAt);
    return Boolean(state.scheduledLocal && state.scheduledLocal !== origLocal);
  };

  const isThumbDirty = (item: ScheduledBatchItem): boolean => {
    const state = drafts[item.draftId];
    return Boolean(state?.thumbnailFile && item.hasEditableYouTube);
  };

  const isItemDirty = (item: ScheduledBatchItem): boolean =>
    item.isEditable && (isMetadataDirty(item) || isTimeDirty(item) || isThumbDirty(item));

  const dirtyItems = batch.items.filter(isItemDirty);
  const dirtyCount = dirtyItems.length;

  useEffect(() => {
    if (dirtyCount === 0) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyCount]);

  const updateItemState = (draftId: string, patch: Partial<ItemDraftState>) => {
    setDrafts((prev) => ({
      ...prev,
      [draftId]: { ...prev[draftId], ...patch },
    }));
  };

  const handlePreviewStagger = () => {
    if (reschedulableItems.length === 0) return;
    const startCheck = validateScheduleTimestamp(
      staggerStart,
      batchEditablePlatforms,
      Date.now()
    );
    if (!startCheck.valid) {
      toast.error(startCheck.error || "Please choose a valid future start date & time.");
      return;
    }

    const baseMs = new Date(staggerStart).getTime();
    const stepMs = (STAGGER_INTERVAL_HOURS[staggerPreset] || 24) * 3600 * 1000;
    const pad = (n: number) => n.toString().padStart(2, "0");

    setDrafts((prev) => {
      const next = { ...prev };
      reschedulableItems.forEach((item, idx) => {
        const d = new Date(baseMs + idx * stepMs);
        const formatted = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
          d.getDate()
        )}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        if (next[item.draftId]) {
          next[item.draftId] = { ...next[item.draftId], scheduledLocal: formatted };
        }
      });
      return next;
    });

    toast.success(
      `Previewed new schedule across ${reschedulableItems.length} unposted video${
        reschedulableItems.length === 1 ? "" : "s"
      }. Click Save All Changes or Save Timeline to apply.`
    );
  };

  const handleSaveTimelineOnly = async () => {
    const timeDirty = reschedulableItems.filter(isTimeDirty);
    if (timeDirty.length === 0) {
      toast("No schedule changes to save yet.");
      return;
    }

    for (const item of timeDirty) {
      const platforms = item.tasks
        .filter((t) => t.canReschedule)
        .map((t) => t.platform);
      const check = validateScheduleTimestamp(
        drafts[item.draftId].scheduledLocal,
        platforms,
        Date.now()
      );
      if (!check.valid) {
        toast.error(`"${item.title}": ${check.error}`);
        return;
      }
    }

    setIsApplyingTimeline(true);
    try {
      const res = await rescheduleBatchItemsAction({
        items: timeDirty.map((item) => ({
          draftId: item.draftId,
          scheduledPublishAt: new Date(drafts[item.draftId].scheduledLocal).toISOString(),
        })),
      });

      if (!res.success) {
        toast.error(res.error || "Could not reschedule batch timeline.");
      } else if (res.warnings.length > 0) {
        toast(
          `Rescheduled ${res.updatedCount} video${res.updatedCount === 1 ? "" : "s"} (${
            res.warnings.length
          } note${res.warnings.length === 1 ? "" : "s"}).`,
          { duration: 5000 }
        );
      } else {
        toast.success(
          `Rescheduled ${res.updatedCount} video${res.updatedCount === 1 ? "" : "s"}!`
        );
      }
      router.refresh();
    } catch (err) {
      toast.error(formatClientActionError(err, "Could not reschedule batch timeline."));
    } finally {
      setIsApplyingTimeline(false);
    }
  };

  const saveSingleItem = async (item: ScheduledBatchItem): Promise<boolean> => {
    const state = drafts[item.draftId];
    if (!state) return false;

    const metaDirty = isMetadataDirty(item);
    const timeDirty = isTimeDirty(item);
    const thumbDirty = isThumbDirty(item);

    if (!metaDirty && !timeDirty && !thumbDirty) {
      return true;
    }

    if (!state.title.trim()) {
      setItemFeedback((prev) => ({
        ...prev,
        [item.draftId]: { type: "error", message: "Title cannot be empty." },
      }));
      return false;
    }

    if (timeDirty) {
      const reschedulePlatforms = item.tasks
        .filter((t) => t.canReschedule)
        .map((t) => t.platform);
      const timeCheck = validateScheduleTimestamp(
        state.scheduledLocal,
        reschedulePlatforms,
        Date.now()
      );
      if (!timeCheck.valid) {
        setItemFeedback((prev) => ({
          ...prev,
          [item.draftId]: {
            type: "error",
            message: timeCheck.error || "Invalid schedule time.",
          },
        }));
        return false;
      }
    }

    const notes: string[] = [];
    const errors: string[] = [];
    const successes: string[] = [];

    // 1. Metadata update (YT, FB, IG caption)
    if (metaDirty) {
      try {
        const metaRes = await updateScheduledVideoMetadataAction({
          draftId: item.draftId,
          title: state.title.trim(),
          description: state.description,
          tags: state.tags,
          categoryId: item.categoryId,
        });
        if (!metaRes.success) {
          errors.push(metaRes.error || "Metadata update failed.");
        } else {
          successes.push(`Metadata (${metaRes.updatedChannels.join(", ")})`);
          notes.push(...metaRes.warnings);
        }
      } catch (err) {
        errors.push(formatClientActionError(err, "Metadata update failed."));
      }
    }

    // 2. YouTube custom thumbnail upload (reuses secured /api/youtube/thumbnail/set)
    if (thumbDirty && state.thumbnailFile && item.editableYouTubeTask) {
      const formData = new FormData();
      formData.append("videoId", item.editableYouTubeTask.videoId);
      formData.append("socialAccountId", item.editableYouTubeTask.socialAccountId);
      formData.append("thumbnail", state.thumbnailFile);

      try {
        const thumbRes = await fetch("/api/youtube/thumbnail/set", {
          method: "POST",
          body: formData,
        });
        const thumbJson = await thumbRes.json().catch(() => ({}));
        if (!thumbRes.ok || thumbJson.success === false) {
          notes.push(
            thumbJson.warning ||
              thumbJson.error ||
              "Custom thumbnail could not be updated on YouTube."
          );
        } else {
          successes.push("YouTube thumbnail");
          updateItemState(item.draftId, { thumbnailFile: null });
        }
      } catch {
        notes.push("Thumbnail upload request failed.");
      }
    }

    // 3. Schedule update
    if (timeDirty) {
      try {
        const reschedRes = await rescheduleBatchItemsAction({
          items: [
            {
              draftId: item.draftId,
              scheduledPublishAt: new Date(state.scheduledLocal).toISOString(),
            },
          ],
        });
        if (!reschedRes.success) {
          errors.push(reschedRes.error || "Reschedule failed.");
        } else {
          successes.push("Schedule time");
          notes.push(...reschedRes.warnings);
        }
      } catch (err) {
        errors.push(formatClientActionError(err, "Reschedule failed."));
      }
    }

    if (errors.length > 0) {
      setItemFeedback((prev) => ({
        ...prev,
        [item.draftId]: {
          type: "error",
          message: [...errors, ...notes].join(" · "),
        },
      }));
      return false;
    }

    setItemFeedback((prev) => ({
      ...prev,
      [item.draftId]: {
        type: notes.length > 0 ? "warning" : "success",
        message:
          notes.length > 0
            ? `Saved: ${successes.join(", ")}. Note: ${notes.join(" · ")}`
            : `Saved: ${successes.join(", ")}.`,
      },
    }));
    return true;
  };

  const handleSaveOne = async (item: ScheduledBatchItem) => {
    if (savingItemId || isSavingAll) return;
    setSavingItemId(item.draftId);
    try {
      const ok = await saveSingleItem(item);
      if (ok) {
        toast.success(`Updated "${drafts[item.draftId]?.title || item.title}".`);
      } else {
        toast.error(`Could not save all changes for "${item.title}".`);
      }
      router.refresh();
    } finally {
      setSavingItemId(null);
    }
  };

  const handleSaveAll = async () => {
    if (dirtyItems.length === 0 || isSavingAll || savingItemId) return;
    setIsSavingAll(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const item of dirtyItems) {
        setSavingItemId(item.draftId);
        const ok = await saveSingleItem(item);
        if (ok) okCount += 1;
        else failCount += 1;
      }
      if (failCount === 0) {
        toast.success(`Saved changes across ${okCount} video${okCount === 1 ? "" : "s"}!`);
      } else {
        toast.error(`Saved ${okCount}, failed ${failCount}. Check inline notes below.`);
      }
      router.refresh();
    } finally {
      setSavingItemId(null);
      setIsSavingAll(false);
    }
  };

  const handleConfirmCancelItem = async () => {
    if (!cancelTarget) return;
    setIsCancelling(true);
    try {
      const res = await cancelBatchItemAction(cancelTarget.draftId);
      if (res.success) {
        if (res.warning) toast(res.warning, { duration: 5000 });
        else toast.success(`Cancelled scheduled drop "${cancelTarget.title}".`);
        setCancelTarget(null);
        router.refresh();
      } else {
        toast.error(res.error || "Failed to cancel scheduled drop.");
      }
    } catch (err) {
      toast.error(formatClientActionError(err, "Failed to cancel scheduled drop."));
    } finally {
      setIsCancelling(false);
    }
  };

  const handleConfirmDeleteBatch = async () => {
    if (isDeletingBatch) return;
    setIsDeletingBatch(true);
    try {
      const res = await deleteBatchAction(batch.batchKey, "delete");
      if (res.success) {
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
        setIsDeleteBatchOpen(false);
        router.push("/history/batches");
        router.refresh();
      } else {
        toast.error(res.error || "Could not delete batch.");
      }
    } catch (err) {
      toast.error(formatClientActionError(err, "Could not delete batch."));
    } finally {
      setIsDeletingBatch(false);
    }
  };

  const addQuickOffset = (item: ScheduledBatchItem, hours: number) => {
    const base = drafts[item.draftId]?.scheduledLocal
      ? new Date(drafts[item.draftId].scheduledLocal)
      : new Date();
    const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
    const next = new Date(Math.max(safeBase.getTime(), Date.now()) + hours * 3600 * 1000);
    const pad = (n: number) => n.toString().padStart(2, "0");
    updateItemState(item.draftId, {
      scheduledLocal: `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(
        next.getDate()
      )}T${pad(next.getHours())}:${pad(next.getMinutes())}`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <Link
            href="/history/batches"
            className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Bulk Scheduled</span>
          </Link>
          <h2 className="text-[18px] font-semibold tracking-tight text-neutral-900 truncate">
            {batch.title}
          </h2>
          <p className="text-xs text-neutral-500 flex flex-wrap items-center gap-2">
            <span>Uploaded <LocalTime date={batch.createdAt} format="short" /></span>
            <span>•</span>
            <span>{batch.totalVideos} videos</span>
            <span>•</span>
            <span>{batch.editableCount} editable</span>
            <span>•</span>
            <span>{batch.liveCount} live (locked)</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {batch.liveTaskCount === 0 &&
            batch.scheduledTaskCount > 0 &&
            batch.inFlightTaskCount === 0 && (
              <AppleButton
                variant="ghost"
                size="sm"
                onClick={() => setIsDeleteBatchOpen(true)}
                disabled={isDeletingBatch || isSavingAll}
                className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200/80"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Batch</span>
              </AppleButton>
            )}

          {dirtyCount > 0 && (
            <AppleButton
              onClick={() => void handleSaveAll()}
              isLoading={isSavingAll}
              loadingText="Saving All..."
              disabled={Boolean(savingItemId && !isSavingAll)}
            >
              <Save className="w-4 h-4" />
              <span>Save All ({dirtyCount})</span>
            </AppleButton>
          )}
        </div>
      </div>

      {/* Batch Auto-Stagger Rescheduler */}
      {reschedulableItems.length > 0 && (
        <AppleCard variant="canvas" className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-neutral-900 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-neutral-500" />
                <span>Batch Auto-Stagger Rescheduler</span>
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                Shifts all {reschedulableItems.length} unposted video
                {reschedulableItems.length === 1 ? "" : "s"}. Already-live videos stay locked.
              </p>
            </div>
            <ScheduleRulesPopover selectedPlatforms={batchEditablePlatforms} align="right" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-700">
                New First Release Date & Time
              </label>
              <input
                type="datetime-local"
                min={bounds.minAttr}
                max={bounds.maxAttr}
                value={staggerStart}
                onChange={(e) => setStaggerStart(e.target.value)}
                className="w-full bg-white text-neutral-900 text-[13px] border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900 tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-700">
                Interval Frequency
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {STAGGER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStaggerPreset(opt.id)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-[4px] border transition-colors cursor-pointer ${
                      staggerPreset === opt.id
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-neutral-50 text-neutral-600 border-neutral-200 hover:text-neutral-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <AppleButton
              variant="secondary"
              size="sm"
              onClick={handlePreviewStagger}
              disabled={isApplyingTimeline || isSavingAll}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Preview New Timeline</span>
            </AppleButton>

            <AppleButton
              size="sm"
              onClick={() => void handleSaveTimelineOnly()}
              isLoading={isApplyingTimeline}
              loadingText="Rescheduling..."
              disabled={
                reschedulableItems.filter(isTimeDirty).length === 0 || isSavingAll
              }
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                Save Timeline ({reschedulableItems.filter(isTimeDirty).length})
              </span>
            </AppleButton>
          </div>
        </AppleCard>
      )}

      {/* Per-Video Editor Cards */}
      <div className="space-y-4">
        {batch.items.map((item, idx) => {
          const state = drafts[item.draftId] || {
            title: item.title,
            description: item.description,
            tags: item.tags,
            scheduledLocal: toLocalDateTimeInput(item.scheduledPublishAt),
            thumbnailFile: null,
          };
          const feedback = itemFeedback[item.draftId];
          const isSavingThis = savingItemId === item.draftId;
          const dirty = isItemDirty(item);
          const itemPlatforms = item.tasks
            .filter((t) => t.canReschedule)
            .map((t) => t.platform);
          const itemBounds = getScheduleBounds(
            itemPlatforms.length > 0 ? itemPlatforms : ["youtube"],
            nowMs
          );
          const livePlatforms = item.tasks
            .filter((t) => t.isLive)
            .map((t) => `${t.platform.toUpperCase()} (${t.channelName})`);

          return (
            <AppleCard
              key={item.draftId}
              variant="canvas"
              className={`p-4 sm:p-5 space-y-4 ${
                !item.isEditable ? "bg-neutral-50/70" : ""
              }`}
            >
              {/* Item Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono text-xs text-neutral-400 shrink-0">
                    #{idx + 1}
                  </span>
                  {item.isEditable ? (
                    item.status === "partial_live" ? (
                      <AppleBadge variant="warning" size="sm">
                        <Clock className="w-3 h-3" />
                        <span>Partial Live</span>
                      </AppleBadge>
                    ) : item.status === "failed" ? (
                      <AppleBadge variant="error" size="sm">
                        <AlertCircle className="w-3 h-3" />
                        <span>Failed</span>
                      </AppleBadge>
                    ) : (
                      <AppleBadge variant="warning" size="sm">
                        <Clock className="w-3 h-3" />
                        <span>Scheduled</span>
                      </AppleBadge>
                    )
                  ) : item.status === "live" ? (
                    <AppleBadge variant="success" size="sm">
                      <Lock className="w-3 h-3" />
                      <span>Live • Locked</span>
                    </AppleBadge>
                  ) : item.status === "partial_live" ? (
                    <AppleBadge variant="warning" size="sm">
                      <Lock className="w-3 h-3" />
                      <span>Partial Live • Locked</span>
                    </AppleBadge>
                  ) : item.status === "failed" ? (
                    <AppleBadge variant="error" size="sm">
                      <AlertCircle className="w-3 h-3" />
                      <span>Failed • Locked</span>
                    </AppleBadge>
                  ) : item.status === "mixed" ? (
                    <AppleBadge variant="warning" size="sm">
                      <Lock className="w-3 h-3" />
                      <span>Mixed • Locked</span>
                    </AppleBadge>
                  ) : (
                    <AppleBadge variant="warning" size="sm">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Publishing • Locked</span>
                    </AppleBadge>
                  )}

                  {dirty && (
                    <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded-[4px] bg-blue-50 text-blue-700 border border-blue-200">
                      Unsaved changes
                    </span>
                  )}
                </div>

                {/* Per-Channel Status Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.tasks.map((task) => (
                    <div
                      key={task.taskId}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border text-[11px] font-medium ${
                        task.isLive
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : task.status === "failed"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-white text-neutral-700 border-neutral-200"
                      }`}
                    >
                      <ChannelAvatar
                        src={task.channelAvatarUrl}
                        alt={task.channelName}
                        platform={task.platform}
                        channelId={task.socialAccountId}
                        className="w-3.5 h-3.5 rounded-full"
                        iconClassName="w-2.5 h-2.5"
                      />
                      <span className="truncate max-w-[110px]">{task.channelName}</span>
                      <PlatformIcon platform={task.platform} variant="brand" className="w-3 h-3" />
                      {task.isLive && task.platformVideoUrl && (
                        <a
                          href={task.platformVideoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-0.5 hover:text-emerald-900"
                          title="Watch live video"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {task.status === "failed" && (
                        <Link
                          href={buildFeedbackErrorUrl({
                            taskId: task.taskId,
                            platform: task.platform,
                            channelName: task.channelName,
                            videoTitle: item.title,
                            errorCode: task.errorCode,
                            errorStage: task.errorStage,
                            errorMessage: task.errorMessage,
                            route: `/history/batches/${encodeURIComponent(batch.batchKey)}`,
                          })}
                          className="ml-0.5 text-rose-700 hover:text-rose-900"
                          title="Report error"
                        >
                          <Bug className="w-3 h-3" />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Partial Live Warning */}
              {item.isEditable && item.hasLivePlatform && (
                <div className="p-2.5 rounded-[4px] bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Already live on <strong>{livePlatforms.join(", ")}</strong>. Edits will only apply to platforms that have not gone live yet.
                  </span>
                </div>
              )}

              {/* Locked Read-only View */}
              {!item.isEditable ? (
                <div className="space-y-2">
                  <h4 className="text-[14px] font-semibold text-neutral-900">
                    {item.title}
                  </h4>
                  {item.description && (
                    <p className="text-xs text-neutral-500 line-clamp-2">
                      {item.description}
                    </p>
                  )}
                  <p className="text-[11px] text-neutral-500 pt-0.5">
                    {item.scheduledPublishAt && (
                      <>
                        {item.status === "live" ? "Published at " : "Scheduled for "}
                        <LocalTime date={item.scheduledPublishAt} format="short" /> ·{" "}
                      </>
                    )}
                    {item.status === "live"
                      ? "Video is already live on all target channels and locked from batch editing."
                      : item.status === "partial_live"
                      ? "Live on some channels; remaining channel failed or cannot be edited."
                      : item.status === "failed"
                      ? "Publishing failed before a remote video was created."
                      : item.status === "mixed"
                      ? "No editable remote videos remain for this entry."
                      : "Publishing is currently in progress."}
                  </p>
                  {item.tasks
                    .filter((t) => t.status === "failed")
                    .map((task) => {
                      const hint = getUploadErrorHint(task.platform, task.errorMessage);
                      return (
                        <div
                          key={`locked-err-${task.taskId}`}
                          className="p-2.5 rounded-[4px] border border-rose-200 bg-rose-50/85 space-y-1 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-rose-800">
                              {task.platform.toUpperCase()} ({task.channelName}) failed
                            </span>
                            <Link
                              href={buildFeedbackErrorUrl({
                                taskId: task.taskId,
                                platform: task.platform,
                                channelName: task.channelName,
                                videoTitle: item.title,
                                errorCode: task.errorCode,
                                errorStage: task.errorStage,
                                errorMessage: task.errorMessage,
                                route: `/history/batches/${encodeURIComponent(batch.batchKey)}`,
                              })}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:underline"
                            >
                              <Bug className="w-3 h-3" />
                              <span>Report Error</span>
                            </Link>
                          </div>
                          <p className="text-rose-800 break-words">
                            {task.errorMessage || "Publishing failed before an error detail was recorded."}
                          </p>
                          {hint && (
                            <p className="text-[11px] text-rose-700/90 leading-snug">{hint}</p>
                          )}
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {/* Left 2 Cols: Title, Description, Tags */}
                  <div className="lg:col-span-2 space-y-3.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-medium text-neutral-800">Title</label>
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            state.title.length > 100
                              ? "text-amber-600"
                              : "text-neutral-400"
                          }`}
                        >
                          {state.title.length}/100 (YT)
                        </span>
                      </div>
                      <input
                        type="text"
                        value={state.title}
                        maxLength={150}
                        disabled={isSavingThis || isSavingAll}
                        onChange={(e) =>
                          updateItemState(item.draftId, { title: e.target.value })
                        }
                        className="w-full bg-white text-[13.5px] font-medium text-neutral-900 border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-medium text-neutral-800">
                          Description / Caption
                        </label>
                        <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                          {state.description.length}/5000
                        </span>
                      </div>
                      <textarea
                        rows={4}
                        maxLength={5000}
                        value={state.description}
                        disabled={isSavingThis || isSavingAll}
                        onChange={(e) =>
                          updateItemState(item.draftId, { description: e.target.value })
                        }
                        className="w-full bg-white text-[13px] text-neutral-900 border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900 resize-y"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-neutral-800 block">
                        Tags / Hashtags
                      </label>
                      <TagInput
                        tags={state.tags}
                        onChange={(nextTags) =>
                          updateItemState(item.draftId, { tags: nextTags })
                        }
                        maxTotalChars={500}
                        disabled={isSavingThis || isSavingAll}
                      />
                    </div>
                  </div>

                  {/* Right Col: Release Time + YouTube Thumbnail */}
                  <div className="space-y-4">
                    {item.canReschedule && (
                      <div className="space-y-2">
                        <label className="text-xs font-medium text-neutral-800 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-neutral-500" />
                          <span>Release Date & Time</span>
                        </label>
                        <input
                          type="datetime-local"
                          min={itemBounds.minAttr}
                          max={itemBounds.maxAttr}
                          value={state.scheduledLocal}
                          disabled={isSavingThis || isSavingAll}
                          onChange={(e) =>
                            updateItemState(item.draftId, {
                              scheduledLocal: e.target.value,
                            })
                          }
                          className="w-full bg-white text-[13px] text-neutral-900 border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900 tabular-nums"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { label: "+2h", hours: 2 },
                            { label: "+1d", hours: 24 },
                            { label: "+7d", hours: 168 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              disabled={isSavingThis || isSavingAll}
                              onClick={() => addQuickOffset(item, preset.hours)}
                              className="px-2 py-0.5 text-[11px] rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-700 hover:bg-neutral-200 cursor-pointer disabled:opacity-50"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* YouTube Thumbnail Replacement */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-neutral-800 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-neutral-500" />
                        <span>YouTube Custom Thumbnail</span>
                      </label>
                      {item.hasEditableYouTube ? (
                        <>
                          <ThumbnailPicker
                            selectedThumbnail={state.thumbnailFile}
                            onThumbnailSelect={(file) =>
                              updateItemState(item.draftId, { thumbnailFile: file })
                            }
                            onThumbnailRemove={() =>
                              updateItemState(item.draftId, { thumbnailFile: null })
                            }
                            disabled={isSavingThis || isSavingAll}
                          />
                          <p className="text-[10.5px] text-neutral-500 leading-snug">
                            Updates the scheduled YouTube video only. Instagram Reels cover images are not editable via API.
                          </p>
                        </>
                      ) : (
                        <div className="p-3 rounded-[4px] border border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500">
                          Thumbnail editing is available for scheduled YouTube videos (not yet live).
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Inline Save Feedback */}
              {feedback && (
                <div
                  className={`p-2.5 rounded-[4px] border text-xs flex items-start gap-2 ${
                    feedback.type === "error"
                      ? "bg-rose-50 border-rose-200 text-rose-800"
                      : feedback.type === "warning"
                      ? "bg-amber-50 border-amber-200 text-amber-800"
                      : "bg-emerald-50 border-emerald-200 text-emerald-800"
                  }`}
                >
                  {feedback.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="break-words">{feedback.message}</span>
                </div>
              )}

              {/* Item Footer Actions */}
              {item.isEditable && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => setCancelTarget(item)}
                    disabled={isSavingThis || isSavingAll || isCancelling}
                    className="inline-flex items-center gap-1.5 text-xs text-rose-600 hover:text-rose-700 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Cancel Unposted Drops</span>
                  </button>

                  <AppleButton
                    size="sm"
                    onClick={() => void handleSaveOne(item)}
                    isLoading={isSavingThis}
                    loadingText="Saving..."
                    disabled={!dirty || isSavingAll}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Video</span>
                  </AppleButton>
                </div>
              )}
            </AppleCard>
          );
        })}
      </div>

      {/* Bottom Save Bar */}
      {editableItems.length > 0 && (
        <div className="p-4 rounded-[6px] bg-white border border-neutral-200 shadow-apple-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-neutral-600">
            {dirtyCount > 0
              ? `${dirtyCount} video${dirtyCount === 1 ? "" : "s"} with unsaved edits.`
              : "All editable videos are synced."}
          </p>
          <div className="flex items-center gap-2 justify-end">
            <Link href="/history/batches">
              <AppleButton variant="ghost" size="sm">
                Back to Batches
              </AppleButton>
            </Link>
            <AppleButton
              size="sm"
              onClick={() => void handleSaveAll()}
              isLoading={isSavingAll}
              loadingText="Saving All..."
              disabled={dirtyCount === 0 || Boolean(savingItemId && !isSavingAll)}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save All Changes ({dirtyCount})</span>
            </AppleButton>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void handleConfirmCancelItem()}
        isLoading={isCancelling}
        variant="danger"
        title="Cancel Scheduled Video?"
        description="This cancels all unposted scheduled drops for this video across YouTube, Facebook, and Instagram queue. Already-live platforms remain untouched."
        confirmLabel="Cancel Drop"
        details={
          cancelTarget
            ? [
                { label: "Video", value: cancelTarget.title },
                {
                  label: "Channels",
                  value: cancelTarget.tasks.map((t) => t.channelName).join(", "),
                },
              ]
            : []
        }
      />

      <ConfirmModal
        isOpen={isDeleteBatchOpen}
        onClose={() => setIsDeleteBatchOpen(false)}
        onConfirm={() => void handleConfirmDeleteBatch()}
        isLoading={isDeletingBatch}
        variant="danger"
        title="Delete Scheduled Batch?"
        requireConfirmText="delete"
        description={`This will cancel ${batch.scheduledTaskCount} unposted scheduled drop${
          batch.scheduledTaskCount === 1 ? "" : "s"
        }, delete scheduled videos from YouTube/Facebook, remove queued Instagram files from storage, and clear this batch from Bulk Scheduled and Calendar.`}
        confirmLabel="Delete Batch"
        details={[
          { label: "Batch", value: batch.title },
          { label: "Videos in Batch", value: `${batch.totalVideos}` },
          {
            label: "Scheduled to Cancel",
            value: `${batch.scheduledTaskCount} task${
              batch.scheduledTaskCount === 1 ? "" : "s"
            }`,
          },
          ...(batch.failedTaskCount > 0
            ? [
                {
                  label: "Failed (Kept in History)",
                  value: `${batch.failedTaskCount} task${
                    batch.failedTaskCount === 1 ? "" : "s"
                  }`,
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
