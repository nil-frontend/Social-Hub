"use client";

import React, { createContext, useContext, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import {
  BatchDispatchModal,
  type BatchDisplayMode,
  type BatchItemDispatchStatus,
} from "@/components/upload/batch-dispatch-modal";
import { showScheduledUndoToast } from "@/components/ui/undo-toast";
import {
  resolveBatchItemMetadata,
  type BatchDefaultsConfig,
  type BatchItemBase,
} from "@/lib/batch/metadata-templates";
import { saveVideoDraft } from "@/app/actions/drafts";
import { cancelBatchDraftsAction } from "@/app/actions/batch";
import {
  dispatchMultiChannelUpload,
  type ChannelUploadProgress,
} from "@/lib/youtube/dispatcher";
import type { SocialAccount } from "@/types/database";

export interface StartBatchJobParams {
  queue: BatchItemBase[];
  batchDefaults: BatchDefaultsConfig;
  targetChannels: SocialAccount[];
  youtubePlaylistByChannel?: Record<string, string>;
  onBatchComplete?: (result: {
    succeededItemIds: string[];
    succeededDraftIds: string[];
    totalCount: number;
    channelCount: number;
  }) => void;
  onBatchUndo?: () => void;
}

interface BatchUploadContextValue {
  isRunning: boolean;
  startBatchJob: (params: StartBatchJobParams) => Promise<void>;
  expandDock: () => void;
}

const BatchUploadContext = createContext<BatchUploadContextValue | null>(null);

export function useBatchUpload() {
  const ctx = useContext(BatchUploadContext);
  if (!ctx) {
    throw new Error("useBatchUpload must be used within BatchUploadProvider");
  }
  return ctx;
}

export const BatchUploadProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();

  const [displayMode, setDisplayMode] = useState<BatchDisplayMode>("hidden");
  const [itemsStatus, setItemsStatus] = useState<BatchItemDispatchStatus[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [isStopping, setIsStopping] = useState(false);

  const stopRequestedRef = useRef(false);
  const runningLockRef = useRef(false);

  const startBatchJob = async ({
    queue,
    batchDefaults,
    targetChannels,
    youtubePlaylistByChannel,
    onBatchComplete,
    onBatchUndo,
  }: StartBatchJobParams) => {
    if (runningLockRef.current || queue.length === 0 || targetChannels.length === 0) {
      return;
    }

    runningLockRef.current = true;
    stopRequestedRef.current = false;

    const initialStatuses: BatchItemDispatchStatus[] = queue.map((item) => ({
      itemId: item.id,
      title: item.title,
      scheduledAt: item.scheduledAt,
      status: "queued",
      channelMap: {},
    }));

    setIsStopping(false);
    setIsFinished(false);
    setIsRunning(true);
    setCurrentIndex(0);
    setItemsStatus(initialStatuses);
    setDisplayMode("modal");

    const succeededDraftIds: string[] = [];
    const succeededItemIds: string[] = [];
    const batchId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : null;

    try {
      for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (stopRequestedRef.current) {
        setItemsStatus((prev) =>
          prev.map((row, idx) => (idx >= i ? { ...row, status: "skipped" } : row))
        );
        break;
      }

      setCurrentIndex(i);
      setItemsStatus((prev) =>
        prev.map((row, idx) => (idx === i ? { ...row, status: "uploading" } : row))
      );

      const resolved = resolveBatchItemMetadata(item, i, batchDefaults);

      try {
        const draftRes = await saveVideoDraft({
          batch_id: batchId,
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
            youtubePlaylistByChannel,
          },
          onProgress: (newMap) => {
            latestMap = newMap;
            setItemsStatus((prev) =>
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
          succeededItemIds.push(item.id);
        }

        const firstErr = chResults.find((c) => c.status === "failed")?.error;
        const finalStatus: BatchItemDispatchStatus["status"] =
          okCount === 0 ? "failed" : failCount > 0 ? "partial" : "done";

        setItemsStatus((prev) =>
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
        setItemsStatus((prev) =>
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
    } finally {
      runningLockRef.current = false;
      setIsRunning(false);
      setIsStopping(false);
    }

    setIsFinished(true);

    try {
      onBatchComplete?.({
        succeededItemIds,
        succeededDraftIds,
        totalCount: queue.length,
        channelCount: targetChannels.length,
      });
    } catch (callbackErr) {
      console.error("[BatchUploadProvider] onBatchComplete failed:", callbackErr);
    }

    if (succeededItemIds.length > 0) {
      router.refresh();

      showScheduledUndoToast({
        title: `Scheduled ${succeededItemIds.length} ${
          succeededItemIds.length === 1 ? "video" : "videos"
        } to Calendar`,
        description: "Click Undo within 10s to cancel uploads & storage files.",
        onUndo: async () => {
          const undoRes = await cancelBatchDraftsAction(succeededDraftIds);
          if (undoRes.success) {
            onBatchUndo?.();
            setDisplayMode("hidden");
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
    <BatchUploadContext.Provider
      value={{
        isRunning,
        startBatchJob,
        expandDock: () => setDisplayMode("modal"),
      }}
    >
      {children}
      <BatchDispatchModal
        displayMode={displayMode}
        itemsStatus={itemsStatus}
        currentIndex={currentIndex}
        isFinished={isFinished}
        isStopping={isStopping}
        onMinimize={() => setDisplayMode("dock")}
        onExpand={() => setDisplayMode("modal")}
        onToggleCollapse={() =>
          setDisplayMode((prev) => (prev === "collapsed" ? "dock" : "collapsed"))
        }
        onStopRemaining={() => {
          stopRequestedRef.current = true;
          setIsStopping(true);
        }}
        onClose={() => setDisplayMode("hidden")}
      />
    </BatchUploadContext.Provider>
  );
};
