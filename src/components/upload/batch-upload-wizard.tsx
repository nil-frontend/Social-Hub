"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { Reorder } from "motion/react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { LocalTime } from "@/components/ui/local-time";
import {
  SortableBatchItem,
  type BatchQueueItem,
} from "@/components/upload/sortable-batch-item";
import { BatchDefaultsPanel } from "@/components/upload/batch-defaults-panel";
import { BatchPasteTitlesModal } from "@/components/upload/batch-paste-titles-modal";
import { BatchVideoPreviewModal } from "@/components/upload/batch-video-preview-modal";
import { HostedUrlGuideModal } from "@/components/upload/hosted-url-guide-modal";
import { YouTubePlaylistPicker } from "@/components/upload/youtube-playlist-picker";
import { useBatchUpload } from "@/components/providers/batch-upload-provider";
import {
  formatMetaPlatformsLabel,
  verifyHostedVideoUrlClient,
} from "@/lib/storage/validate-hosted-url-client";
import {
  DEFAULT_BATCH_CONFIG,
  cleanVideoFilename,
  matchFilesToBatchDraftItems,
  renderBatchTokens,
  type BatchDefaultsConfig,
} from "@/lib/batch/metadata-templates";
import {
  STAGGER_OPTIONS,
  STAGGER_INTERVAL_HOURS,
  applyStaggerToQueue,
  type StaggerIntervalPreset,
} from "@/lib/calendar/staggered-scheduler";
import { generateBatchMetadataAction } from "@/app/actions/ai";
import { deleteVideoDraft, saveBatchDraft } from "@/app/actions/drafts";
import {
  getScheduleBounds,
  validateScheduleTimestamp,
} from "@/lib/utils/schedule-bounds";
import { ScheduleRulesPopover } from "@/components/upload/schedule-rules-popover";
import { SUPABASE_FREE_FILE_LIMIT_BYTES } from "@/lib/storage/hosted-url";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { SocialPlatform } from "@/lib/validation/video-preflight";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import type {
  BatchDraftItemPayload,
  SocialAccount,
  VideoDraft,
} from "@/types/database";
import {
  UploadCloud,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Layers,
  ArrowRight,
  Check,
  Bookmark,
  FileVideo,
  X,
} from "lucide-react";

interface BatchUploadWizardProps {
  channels: SocialAccount[];
  draftToLoad?: { draft: VideoDraft; key: number } | null;
  onDraftSaved?: (draft: VideoDraft) => void;
  onDraftDeleted?: (draftId: string) => void;
  onOpenDrafts?: () => void;
}

export const BatchUploadWizard: React.FC<BatchUploadWizardProps> = ({
  channels,
  draftToLoad,
  onDraftSaved,
  onDraftDeleted,
  onOpenDrafts,
}) => {
  const { isRunning: isBatchRunning, startBatchJob, expandDock } = useBatchUpload();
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
  const [nowMs, setNowMs] = useState<number>(0);
  useEffect(() => {
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const bounds = getScheduleBounds(selectedPlatforms, nowMs || 0);
  const minAttr = nowMs > 0 ? bounds.minAttr : undefined;
  const maxAttr = nowMs > 0 ? bounds.maxAttr : undefined;
  const { hasFacebookLimit } = bounds;

  // Staggering State (deterministic on SSR when deep-linked directly to a batch draft)
  const getDefaultStartDate = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  const [startDateTime, setStartDateTime] = useState<string>(
    () => draftToLoad?.draft?.batch_payload?.startDateTime || ""
  );
  useEffect(() => {
    if (!startDateTime) {
      setStartDateTime(getDefaultStartDate());
    }
  }, [startDateTime]);
  const [intervalPreset, setIntervalPreset] = useState<StaggerIntervalPreset>("24h");
  const [batchDefaults, setBatchDefaults] = useState<BatchDefaultsConfig>(DEFAULT_BATCH_CONFIG);
  const [youtubePlaylistByChannel, setYoutubePlaylistByChannel] = useState<Record<string, string>>({});
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [isSavingDrafts, setIsSavingDrafts] = useState(false);
  const [isAutoVerifyingUrls, setIsAutoVerifyingUrls] = useState(false);
  const [isHostedGuideOpen, setIsHostedGuideOpen] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suggestSettingsKey, setSuggestSettingsKey] = useState(false);
  const [currentBatchDraftId, setCurrentBatchDraftId] = useState<string | null>(null);
  const [pendingDraftItems, setPendingDraftItems] = useState<BatchDraftItemPayload[]>([]);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const lastLoadedDraftKeyRef = useRef<number | null>(null);
  const latestStateRef = useRef({
    queue,
    pendingDraftItems,
    currentBatchDraftId,
    startDateTime,
    intervalPreset,
    batchDefaults,
    selectedChannelIds,
    youtubePlaylistByChannel,
  });

  useEffect(() => {
    latestStateRef.current = {
      queue,
      pendingDraftItems,
      currentBatchDraftId,
      startDateTime,
      intervalPreset,
      batchDefaults,
      selectedChannelIds,
      youtubePlaylistByChannel,
    };
  }, [
    queue,
    pendingDraftItems,
    currentBatchDraftId,
    startDateTime,
    intervalPreset,
    batchDefaults,
    selectedChannelIds,
    youtubePlaylistByChannel,
  ]);

  const hasInstagramSelected = selectedPlatforms.includes("instagram");
  const hasFacebookSelected = selectedPlatforms.includes("facebook");
  const hasMetaSelected = hasInstagramSelected || hasFacebookSelected;
  const metaLabel = formatMetaPlatformsLabel(hasInstagramSelected, hasFacebookSelected);

  // Restore saved batch draft once per draft selection (never wipe files on background refreshes)
  useEffect(() => {
    if (!draftToLoad?.draft) return;
    if (lastLoadedDraftKeyRef.current === draftToLoad.key) return;
    lastLoadedDraftKeyRef.current = draftToLoad.key;

    const { draft } = draftToLoad;
    if (draft.draft_type !== "batch" || !draft.batch_payload) return;

    const payload = draft.batch_payload;
    setCurrentBatchDraftId(draft.id);
    if (payload.startDateTime) setStartDateTime(payload.startDateTime);
    if (payload.intervalPreset) setIntervalPreset(payload.intervalPreset);
    if (payload.batchDefaults) setBatchDefaults(payload.batchDefaults);
    if (Array.isArray(payload.selectedChannelIds)) {
      const activeIds = new Set(channels.filter((c) => c.is_active).map((c) => c.id));
      const restored = payload.selectedChannelIds.filter((id) => activeIds.has(id));
      if (restored.length > 0) setSelectedChannelIds(restored);
    }
    setYoutubePlaylistByChannel(payload.youtubePlaylistByChannel || {});
    const restoredItems = Array.isArray(payload.items) ? payload.items : [];
    setQueue([]);
    setPendingDraftItems(restoredItems);
    setDraftNotice(
      `Restored batch draft "${draft.title}". Drop the ${restoredItems.length} local video file${
        restoredItems.length === 1 ? "" : "s"
      } below to auto-reattach all saved titles, tags, and schedules.`
    );
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [draftToLoad, channels]);

  // Handle Multi-File Selection (auto-matches pending items when resuming a batch draft)
  const handleFilesAdded = (newFiles: FileList | File[]) => {
    if (isBatchRunning) return;
    const rawFiles = Array.from(newFiles);
    if (rawFiles.length === 0) return;

    const validFiles = rawFiles.filter(
      (f) =>
        f.size > 0 &&
        (f.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv)$/i.test(f.name))
    );

    if (validFiles.length === 0) {
      toast.error("Please select valid non-empty video files (MP4, MOV, or WebM).");
      return;
    }

    const startCheck = validateScheduleTimestamp(startDateTime, selectedPlatforms);
    const parsedBase = new Date(startDateTime || Date.now());
    const safeBaseDate =
      !isNaN(parsedBase.getTime()) && startCheck.valid
        ? parsedBase
        : startCheck.earliestValidDate;
    const intervalHours = STAGGER_INTERVAL_HOURS[intervalPreset] || 24;
    const { matchedEntries, remainingPending } = matchFilesToBatchDraftItems(
      validFiles,
      pendingDraftItems
    );
    const matchedCount = matchedEntries.filter((e) => e.draftItem !== null).length;

    const existingCount = queue.length;
    let unmatchedOffset = 0;
    const newItems: BatchQueueItem[] = matchedEntries.map(({ file, draftItem }, idx) => {
      if (draftItem) {
        return {
          id: `${file.name}-${Date.now()}-${idx}`,
          file,
          title: draftItem.title,
          hook: draftItem.hook,
          customDescription: draftItem.customDescription,
          customTags: draftItem.customTags,
          hostedVideoUrl: draftItem.hostedVideoUrl,
          scheduledAt: draftItem.scheduledAt,
          isCustomTime: draftItem.isCustomTime,
        };
      }

      const cleanTitle = cleanVideoFilename(file.name);
      const scheduledMs =
        safeBaseDate.getTime() +
        (existingCount + unmatchedOffset) * intervalHours * 3600 * 1000;
      unmatchedOffset += 1;

      return {
        id: `${file.name}-${Date.now()}-${idx}`,
        file,
        title: cleanTitle,
        scheduledAt: new Date(scheduledMs).toISOString(),
      };
    });

    if (matchedCount > 0) {
      setPendingDraftItems(remainingPending);
      toast.success(
        `Matched ${matchedCount} saved item${matchedCount === 1 ? "" : "s"} from batch draft!`
      );
      if (remainingPending.length === 0) {
        setDraftNotice(null);
      }
    }

    if (existingCount + newItems.length > 15) {
      toast.error("Queue holds up to 15 videos per batch — extra files were skipped.");
    }

    setQueue((prev) => [...prev, ...newItems].slice(0, 15)); // Limit to max 15 per batch
  };

  // Auto-recalculate stagger slots for non-custom items whenever order, size, start time, or interval changes
  const recalculateStaggerSlots = (
    items: BatchQueueItem[],
    nextStart: string = startDateTime,
    nextPreset: StaggerIntervalPreset = intervalPreset
  ): BatchQueueItem[] => {
    return applyStaggerToQueue(
      items,
      nextStart || new Date(),
      nextPreset
    );
  };

  const handleReorder = (newOrder: BatchQueueItem[]) => {
    if (isBatchRunning) return;
    setQueue(recalculateStaggerSlots(newOrder));
  };

  const handleRemoveItem = (id: string) => {
    if (isBatchRunning) return;
    setQueue((prev) => recalculateStaggerSlots(prev.filter((item) => item.id !== id)));
  };

  const handleTitleChange = (id: string, newTitle: string) => {
    if (isBatchRunning) return;
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title: newTitle } : item))
    );
  };

  const handleDetailsChange = (
    id: string,
    patch: Partial<
      Pick<
        BatchQueueItem,
        | "hook"
        | "customDescription"
        | "customTags"
        | "hostedVideoUrl"
        | "pendingHostedUrl"
        | "hostedUrlError"
      >
    >
  ) => {
    if (isBatchRunning || isAutoVerifyingUrls) return;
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
    setErrorMessage(null);
    setSuggestSettingsKey(false);
    let res: Awaited<ReturnType<typeof generateBatchMetadataAction>>;
    try {
      res = await generateBatchMetadataAction({
        topicContext,
        tone,
        items: queue.map((q) => ({
          id: q.id,
          filename: q.file.name,
          currentTitle: q.title,
        })),
      });
    } catch (err) {
      const msg = formatClientActionError(err, "Failed to generate batch metadata.");
      setErrorMessage(msg);
      toast.error(msg);
      return;
    } finally {
      setIsGeneratingAI(false);
    }

    if (!res.success || !res.data) {
      const msg = res.error || "Failed to generate batch metadata.";
      setErrorMessage(msg);
      setSuggestSettingsKey(Boolean(res.suggestSettingsKey));
      toast.error(msg);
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
    if (isBatchRunning) return;
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, scheduledAt: isoString, isCustomTime: true } : item
      )
    );
  };

  const snapStartDateToValid = (silent = false) => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    const check = validateScheduleTimestamp(startDateTime, selectedPlatforms, freshNow);
    if (check.valid) return;

    const nextStart =
      check.isTooFar && bounds.maxAttr ? bounds.maxAttr : check.earliestValidLocalInput;
    setStartDateTime(nextStart);
    setQueue((prev) => applyStaggerToQueue(prev, nextStart, intervalPreset));
    if (!silent) {
      toast("Past or too-soon start date adjusted to earliest valid release slot.");
    }
  };

  // Recalculate all Staggered Schedules (resets custom times cleanly)
  const handleApplyStagger = () => {
    if (isBatchRunning || queue.length === 0) return;

    const startCheck = validateScheduleTimestamp(startDateTime, selectedPlatforms);
    if (!startCheck.valid) {
      const msg = startCheck.error || "Please select a valid future start date & time.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const baseDate = new Date(startDateTime);
    setQueue((prev) =>
      applyStaggerToQueue(prev, baseDate, intervalPreset, { resetCustom: true })
    );

    toast.success("Stagger schedule applied across queue.");
    setErrorMessage(null);
  };

  // Channel toggling (guards against disconnected/inactive accounts)
  const toggleChannel = (id: string) => {
    if (isBatchRunning) return;
    const ch = channels.find((c) => c.id === id);
    if (ch && !ch.is_active && !selectedChannelIds.includes(id)) {
      toast.error(`"${ch.account_name}" is disconnected. Reconnect it in Channels first.`);
      return;
    }
    setSelectedChannelIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const toBatchDraftItems = (items: BatchQueueItem[]): BatchDraftItemPayload[] =>
    items.map((item) => ({
      title: item.title.trim() || cleanVideoFilename(item.file.name),
      filename: item.file.name,
      fileSizeBytes: item.file.size,
      hook: item.hook,
      customDescription: item.customDescription,
      customTags: item.customTags,
      hostedVideoUrl: item.hostedVideoUrl,
      scheduledAt: item.scheduledAt,
      isCustomTime: item.isCustomTime,
    }));

  const buildBatchDraftPayload = (
    combinedItems: BatchDraftItemPayload[],
    stateSnapshot: {
      currentBatchDraftId: string | null;
      startDateTime: string;
      intervalPreset: StaggerIntervalPreset;
      batchDefaults: BatchDefaultsConfig;
      selectedChannelIds: string[];
      youtubePlaylistByChannel: Record<string, string>;
    }
  ) => {
    const firstTitle = combinedItems[0].title;
    const summaryTitle =
      combinedItems.length === 1
        ? `${firstTitle} (Batch Draft)`
        : `${firstTitle} (+${combinedItems.length - 1} more)`;
    const totalBytes = combinedItems.reduce((sum, i) => sum + (i.fileSizeBytes || 0), 0);

    const selectedSet = new Set(stateSnapshot.selectedChannelIds);
    const cleanPlaylists: Record<string, string> = {};
    for (const [chId, plId] of Object.entries(stateSnapshot.youtubePlaylistByChannel)) {
      const trimmedPl = plId ? plId.trim() : "";
      if (selectedSet.has(chId) && /^[a-zA-Z0-9_-]{8,64}$/.test(trimmedPl)) {
        cleanPlaylists[chId] = trimmedPl;
      }
    }

    return {
      id: stateSnapshot.currentBatchDraftId,
      title: summaryTitle.slice(0, 140),
      description: stateSnapshot.batchDefaults.descriptionTemplate,
      tags: stateSnapshot.batchDefaults.defaultTags,
      category_id: stateSnapshot.batchDefaults.categoryId,
      privacy_status: stateSnapshot.batchDefaults.privacyStatus,
      scheduled_publish_at: combinedItems[0].scheduledAt || null,
      original_filename: `${combinedItems.length} videos (${stateSnapshot.intervalPreset} stagger)`,
      file_size_bytes: totalBytes,
      batch_payload: {
        startDateTime: stateSnapshot.startDateTime,
        intervalPreset: stateSnapshot.intervalPreset,
        batchDefaults: stateSnapshot.batchDefaults,
        selectedChannelIds: stateSnapshot.selectedChannelIds,
        youtubePlaylistByChannel: cleanPlaylists,
        items: combinedItems,
      },
    };
  };

  // Save entire Bulk Upload session as ONE unified Batch Draft
  const handleSaveBatchDrafts = async () => {
    const liveItems = toBatchDraftItems(queue);
    const combinedItems = [...liveItems, ...pendingDraftItems].slice(0, 15);
    if (combinedItems.length === 0 || isSavingDrafts) return;

    setIsSavingDrafts(true);
    setErrorMessage(null);

    try {
      const payload = buildBatchDraftPayload(combinedItems, {
        currentBatchDraftId,
        startDateTime,
        intervalPreset,
        batchDefaults,
        selectedChannelIds,
        youtubePlaylistByChannel,
      });
      const res = await saveBatchDraft(payload);

      if (res.error) {
        if (res.notFound) setCurrentBatchDraftId(null);
        toast.error(res.error);
        setErrorMessage(res.error);
      } else {
        if (res.draftId) setCurrentBatchDraftId(res.draftId);
        if (res.draft) onDraftSaved?.(res.draft);
        toast.success(
          currentBatchDraftId
            ? `Updated batch draft (${combinedItems.length} videos).`
            : `Saved batch draft (${combinedItems.length} videos).`
        );
      }
    } catch (err) {
      const msg = formatClientActionError(err, "Failed to save batch draft.");
      toast.error(msg);
      setErrorMessage(msg);
    } finally {
      setIsSavingDrafts(false);
    }
  };

  // Validate & auto-verify any unverified pasted Hosted URLs before opening confirmation modal
  const handleOpenBatchConfirm = async () => {
    if (queue.length === 0 || isBatchRunning || isAutoVerifyingUrls) return;
    if (selectedChannelIds.length === 0) {
      setErrorMessage("Please select at least one connected channel for this batch.");
      return;
    }

    const candidates = hasMetaSelected
      ? queue.filter((item) => !item.hostedVideoUrl && item.pendingHostedUrl?.trim())
      : [];

    let workingQueue = queue;

    if (candidates.length > 0) {
      setIsAutoVerifyingUrls(true);
      try {
        const verifiedUpdates = new Map<
          string,
          { hostedVideoUrl?: string; pendingHostedUrl?: string; hostedUrlError?: string | null }
        >();
        let okCount = 0;
        let failCount = 0;

        for (const item of candidates) {
          const res = await verifyHostedVideoUrlClient(item.pendingHostedUrl || "");
          if (res.ok) {
            okCount++;
            verifiedUpdates.set(item.id, {
              hostedVideoUrl: res.normalizedUrl,
              pendingHostedUrl: res.normalizedUrl,
              hostedUrlError: null,
            });
          } else {
            failCount++;
            verifiedUpdates.set(item.id, {
              hostedVideoUrl: undefined,
              hostedUrlError: res.error,
            });
          }
        }

        workingQueue = workingQueue.map((item) => {
          const patch = verifiedUpdates.get(item.id);
          return patch ? { ...item, ...patch } : item;
        });
        setQueue(workingQueue);

        if (okCount > 0) {
          toast.success(
            `Auto-verified ${okCount} Hosted Video URL${okCount > 1 ? "s" : ""}.`
          );
        }
        if (failCount > 0) {
          toast.error(
            `${failCount} pasted Hosted Video URL${failCount > 1 ? "s" : ""} failed verification. Review the alert or guide before confirming.`
          );
        }
      } finally {
        setIsAutoVerifyingUrls(false);
      }
    }

    const invalidItem = workingQueue.find(
      (item) => !validateScheduleTimestamp(item.scheduledAt, selectedPlatforms).valid
    );
    if (invalidItem) {
      const itemCheck = validateScheduleTimestamp(
        invalidItem.scheduledAt,
        selectedPlatforms
      );
      const msg =
        itemCheck.error ||
        `Video "${invalidItem.title}" has a past or invalid scheduled time.`;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setErrorMessage(null);
    setIsConfirmOpen(true);
  };

  // Sequential real dispatch (Option A): uploads Instagram -> scheduled-videos Storage (+ pg_cron)
  // and YouTube/Facebook -> native platform schedulers, saving real publish_tasks per channel.
  const handleSubmitBatch = async () => {
    if (queue.length === 0 || selectedChannelIds.length === 0 || isBatchRunning) return;

    const targetChannels = channels.filter((c) => selectedChannelIds.includes(c.id));
    if (targetChannels.length === 0) return;

    setIsConfirmOpen(false);
    setErrorMessage(null);
    setSuccessMessage(null);

    await startBatchJob({
      queue,
      batchDefaults,
      targetChannels,
      youtubePlaylistByChannel,
      onBatchComplete: ({ succeededItemIds, totalCount, channelCount }) => {
        const succeededSet = new Set(succeededItemIds);
        const snap = latestStateRef.current;
        const remainingQueue = snap.queue.filter((item) => !succeededSet.has(item.id));
        setQueue((prev) => prev.filter((item) => !succeededSet.has(item.id)));

        if (snap.currentBatchDraftId && succeededItemIds.length > 0) {
          const activeDraftId = snap.currentBatchDraftId;
          const remainingCombined = [
            ...toBatchDraftItems(remainingQueue),
            ...snap.pendingDraftItems,
          ].slice(0, 15);

          if (remainingCombined.length === 0) {
            setCurrentBatchDraftId(null);
            void deleteVideoDraft(activeDraftId)
              .then((ok) => {
                if (ok) onDraftDeleted?.(activeDraftId);
              })
              .catch(() => {
                // Non-fatal post-dispatch cleanup
              });
          } else {
            const updatedPayload = buildBatchDraftPayload(remainingCombined, snap);
            void saveBatchDraft(updatedPayload)
              .then((res) => {
                if (res.error) {
                  toast.error(res.error);
                } else if (res.draft) {
                  onDraftSaved?.(res.draft);
                }
              })
              .catch((err) => {
                toast.error(formatClientActionError(err, "Could not update remaining batch draft."));
              });
          }
        }
        setSuccessMessage(
          `Scheduled ${succeededItemIds.length} of ${totalCount} videos across ${channelCount} channel${channelCount !== 1 ? "s" : ""
          }.`
        );
      },
      onBatchUndo: () => {
        setSuccessMessage(null);
      },
    });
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
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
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
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-800 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-snug break-words">{errorMessage}</span>
          </div>
          {suggestSettingsKey && (
            <Link
              href="/settings"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-[11.5px] font-medium transition-colors shrink-0"
            >
              <span>Put your own API key in Settings</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}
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
                  disabled={isBatchRunning}
                  onClick={() => setQueue([])}
                  className="text-xs text-rose-600 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Clear All
                </button>
              )}
            </div>

            <div
              onClick={() => {
                if (!isBatchRunning) fileInputRef.current?.click();
              }}
              onDragOver={(e) => {
                if (!isBatchRunning) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (!isBatchRunning && e.dataTransfer.files) {
                  handleFilesAdded(e.dataTransfer.files);
                }
              }}
              className={`border-2 border-dashed border-apple-hairline rounded-2xl p-8 text-center bg-apple-canvas transition-all group shadow-2xs ${
                isBatchRunning
                  ? "opacity-60 cursor-not-allowed"
                  : "hover:border-apple-blue/50 hover:bg-apple-parchment/30 cursor-pointer"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                disabled={isBatchRunning}
                accept="video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleFilesAdded(e.target.files);
                  e.target.value = "";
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

            {draftNotice && (
              <div className="p-3 rounded-[6px] bg-emerald-50 border border-emerald-200/80 text-xs text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{draftNotice}</span>
                </div>
                {onOpenDrafts && (
                  <button
                    type="button"
                    onClick={onOpenDrafts}
                    className="font-semibold underline underline-offset-2 text-emerald-900 hover:text-emerald-700 cursor-pointer shrink-0"
                  >
                    View Saved Drafts
                  </button>
                )}
              </div>
            )}

            {pendingDraftItems.length > 0 && (
              <div className="p-3.5 rounded-[6px] bg-amber-50/80 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                    <FileVideo className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      Waiting for {pendingDraftItems.length} file
                      {pendingDraftItems.length === 1 ? "" : "s"} from saved batch draft
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDraftItems([]);
                      setDraftNotice(null);
                    }}
                    className="text-[11px] font-medium text-amber-800 hover:text-amber-950 inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {pendingDraftItems.map((pItem, idx) => (
                    <div
                      key={`${pItem.filename}-${idx}`}
                      className="px-2.5 py-1.5 rounded-[4px] bg-white border border-amber-200/80 flex items-center justify-between gap-2 text-[11.5px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10px] text-amber-700 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-medium text-neutral-900 truncate">
                          {pItem.title}
                        </span>
                        <span className="font-mono text-[10.5px] text-neutral-500 truncate">
                          ({pItem.filename})
                        </span>
                      </div>
                      <LocalTime
                        date={pItem.scheduledAt}
                        format="short"
                        className="text-[10.5px] text-neutral-600 shrink-0 tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-apple-ink">
                      First Video Release Date & Time
                    </label>
                    <ScheduleRulesPopover selectedPlatforms={selectedPlatforms} align="right" />
                  </div>
                  <input
                    type="datetime-local"
                    min={minAttr}
                    max={maxAttr}
                    value={startDateTime}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setStartDateTime(nextStart);
                      if (nextStart) {
                        setQueue((prev) =>
                          applyStaggerToQueue(prev, nextStart, intervalPreset)
                        );
                      }
                    }}
                    onBlur={() => snapStartDateToValid(false)}
                    className={`w-full bg-white text-neutral-900 text-[13px] border rounded-[4px] px-3 py-2 outline-none font-medium tabular-nums ${
                      nowMs > 0 &&
                      !validateScheduleTimestamp(startDateTime, selectedPlatforms, nowMs).valid
                        ? "border-rose-400 focus:border-rose-500"
                        : "border-neutral-200 focus:border-neutral-900"
                    }`}
                  />
                  {(() => {
                    if (nowMs <= 0) return null;
                    const startCheck = validateScheduleTimestamp(
                      startDateTime,
                      selectedPlatforms,
                      nowMs
                    );
                    if (!startCheck.valid && startCheck.error) {
                      return (
                        <div className="p-2 rounded-[4px] bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex flex-wrap items-center justify-between gap-2">
                          <span>{startCheck.error}</span>
                          <button
                            type="button"
                            onClick={() => snapStartDateToValid(true)}
                            className="px-2 py-0.5 rounded-[4px] bg-white border border-rose-300 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                          >
                            Use Earliest Valid
                          </button>
                        </div>
                      );
                    }
                    return null;
                  })()}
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
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {STAGGER_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setIntervalPreset(opt.id);
                          setQueue((prev) =>
                            applyStaggerToQueue(
                              prev,
                              startDateTime || new Date(),
                              opt.id
                            )
                          );
                        }}
                        className={`px-2 py-2 sm:py-1.5 text-xs font-medium rounded-lg border transition-all text-center cursor-pointer ${intervalPreset === opt.id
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
              <h3 className="text-[14.5px] font-semibold text-neutral-900 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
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
                    minAttr={minAttr || ""}
                    maxAttr={maxAttr}
                    selectedPlatforms={selectedPlatforms}
                    hasInstagramSelected={hasInstagramSelected}
                    hasFacebookSelected={hasFacebookSelected}
                    onTitleChange={handleTitleChange}
                    onDetailsChange={handleDetailsChange}
                    onTimeConfirm={handleTimeConfirm}
                    onRemove={handleRemoveItem}
                    onPreview={(queued) => setPreviewItemId(queued.id)}
                  />
                ))}
              </Reorder.Group>
            </section>
          )}

          {/* Bottom Action Bar */}
          <section className="p-4 rounded-[6px] bg-white border border-neutral-200 shadow-apple-soft flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-800 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[14px] font-semibold text-apple-ink tracking-tight">
                  Ready to Schedule Batch?
                </h4>
                <p className="text-xs text-apple-ink-muted">
                  {queue.length === 0
                    ? "Drop video files above to build your staggered queue."
                    : selectedChannelIds.length === 0
                      ? "Select target channels on the right to proceed."
                      : `Ready to schedule ${queue.length} video${queue.length !== 1 ? "s" : ""} across ${selectedChannelIds.length} channel${selectedChannelIds.length !== 1 ? "s" : ""}.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
              <AppleButton
                type="button"
                variant="secondary"
                size="md"
                onClick={handleSaveBatchDrafts}
                isLoading={isSavingDrafts}
                loadingText={currentBatchDraftId ? "Updating Draft..." : "Saving Draft..."}
                disabled={(queue.length === 0 && pendingDraftItems.length === 0) || isBatchRunning}
              >
                <Bookmark className="w-4 h-4 mr-1" />
                <span>{currentBatchDraftId ? "Update Batch Draft" : "Save Batch Draft"}</span>
              </AppleButton>

              <AppleButton
                type="button"
                size="md"
                onClick={() => void handleOpenBatchConfirm()}
                isLoading={isBatchRunning || isAutoVerifyingUrls}
                loadingText={
                  isAutoVerifyingUrls ? "Verifying Hosted URLs..." : "Queuing Batch..."
                }
                disabled={
                  queue.length === 0 ||
                  selectedChannelIds.length === 0 ||
                  isBatchRunning ||
                  isAutoVerifyingUrls
                }
                className="shadow-apple-soft"
              >
                <Calendar className="w-4 h-4 mr-1.5" />
                <span>
                  {queue.length > 0
                    ? `Schedule ${queue.length} Video${queue.length !== 1 ? "s" : ""}`
                    : "Schedule Batch"}
                </span>
              </AppleButton>
            </div>
          </section>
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
                const isInactive = !channel.is_active;
                return (
                  <div
                    key={channel.id}
                    onClick={() => toggleChannel(channel.id)}
                    className={`p-3 rounded-xl border flex items-center justify-between transition-all ${isInactive
                        ? "bg-amber-50/40 border-amber-200/80 opacity-75 cursor-not-allowed"
                        : isSelected
                        ? "bg-apple-parchment border-apple-ink/20 cursor-pointer"
                        : "bg-apple-canvas border-apple-hairline opacity-60 cursor-pointer"
                      }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ChannelAvatar
                        src={channel.account_avatar_url}
                        alt={channel.account_name}
                        platform={channel.platform}
                        channelId={channel.id}
                        showPlatformBadge
                        className="w-7 h-7 rounded-[4px] border border-neutral-200"
                        iconClassName="w-3.5 h-3.5"
                      />
                      <div className="min-w-0">
                        <span className="text-xs font-medium text-apple-ink truncate block">
                          {channel.account_name}
                        </span>
                        {isInactive && (
                          <span className="text-[10px] text-amber-700 font-medium block">
                            Disconnected • Reconnect in Channels
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${isSelected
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

            <YouTubePlaylistPicker
              selectedChannels={channels.filter((c) => selectedChannelIds.includes(c.id))}
              selectedPlaylists={youtubePlaylistByChannel}
              onChange={setYoutubePlaylistByChannel}
              disabled={isBatchRunning}
              variant="embedded"
            />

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
              disabled={
                queue.length === 0 ||
                selectedChannelIds.length === 0 ||
                isBatchRunning ||
                isAutoVerifyingUrls
              }
              isLoading={isBatchRunning || isAutoVerifyingUrls}
              loadingText={
                isAutoVerifyingUrls ? "Verifying Hosted URLs..." : "Queuing Batch..."
              }
              onClick={() => void handleOpenBatchConfirm()}
            >
              <Calendar className="w-4 h-4 mr-1.5" />
              <span>
                {`Schedule ${queue.length} Video${queue.length !== 1 ? "s" : ""}`}
              </span>
            </AppleButton>

            {isBatchRunning && (
              <button
                type="button"
                onClick={expandDock}
                className="w-full text-center text-[12px] font-medium text-neutral-600 hover:text-neutral-900 underline underline-offset-2 pt-1 cursor-pointer"
              >
                Show upload progress window
              </button>
            )}
          </AppleCard>
        </div>
      </div>

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleSubmitBatch}
        isLoading={isBatchRunning}
        title="Confirm Batch Schedule"
        description={`You are about to queue ${queue.length} video${queue.length !== 1 ? "s" : ""
          } onto your Content Calendar.`}
        confirmLabel={`Confirm & Schedule (${queue.length})`}
        warningTitle={
          hasMetaSelected &&
          queue.some((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
            ? `${metaLabel} > 50 MB Distribution Warning`
            : undefined
        }
        warningMessage={
          hasMetaSelected &&
          queue.some((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
            ? `${metaLabel} video distribution can fail (or be skipped for scheduled Instagram drops) if these > 50 MB files do not have a verified Hosted Video URL in their row drawer:`
            : undefined
        }
        warningItems={
          hasMetaSelected
            ? queue
                .filter((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
                .map((q) => `${q.file.name} (${(q.file.size / (1024 * 1024)).toFixed(1)} MB)`)
            : []
        }
        warningAction={
          hasMetaSelected &&
          queue.some((q) => q.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES && !q.hostedVideoUrl)
            ? {
                label: "See Hosted URL Guide",
                onClick: () => setIsHostedGuideOpen(true),
              }
            : undefined
        }
        details={[
          { label: "Total Videos", value: `${queue.length}` },
          {
            label: "Target Channels",
            value: `${selectedChannelIds.length} channel${selectedChannelIds.length !== 1 ? "s" : ""
              }`,
          },
          {
            label: "Privacy / Visibility",
            value:
              batchDefaults.privacyStatus === "public"
                ? "Public (on release)"
                : batchDefaults.privacyStatus === "unlisted"
                  ? selectedPlatforms.includes("youtube")
                    ? "Unlisted (YT public on release)"
                    : "Unlisted"
                  : "Private",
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

      <BatchVideoPreviewModal
        items={queue}
        activeIndex={
          previewItemId
            ? (() => {
              const idx = queue.findIndex((q) => q.id === previewItemId);
              return idx >= 0 ? idx : null;
            })()
            : null
        }
        onClose={() => setPreviewItemId(null)}
        onSelectIndex={(idx) => {
          if (queue[idx]) setPreviewItemId(queue[idx].id);
        }}
      />

      <HostedUrlGuideModal
        isOpen={isHostedGuideOpen}
        onClose={() => setIsHostedGuideOpen(false)}
      />
    </div>
  );
};
