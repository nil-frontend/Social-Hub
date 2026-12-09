"use client";

import React, { useEffect, useState } from "react";
import { LocalTime } from "@/components/ui/local-time";
import type { BatchQueueItem } from "@/components/upload/sortable-batch-item";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileVideo,
} from "lucide-react";

interface BatchVideoPreviewModalProps {
  items: BatchQueueItem[];
  activeIndex: number | null;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
}

export const BatchVideoPreviewModal: React.FC<BatchVideoPreviewModalProps> = ({
  items,
  activeIndex,
  onClose,
  onSelectIndex,
}) => {
  const item =
    activeIndex !== null && activeIndex >= 0 && activeIndex < items.length
      ? items[activeIndex]
      : null;

  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!item?.file) {
      setVideoUrl(null);
      return;
    }

    const url = URL.createObjectURL(item.file);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [item?.id, item?.file]);

  useEffect(() => {
    if (!item) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && activeIndex !== null && activeIndex > 0) {
        onSelectIndex(activeIndex - 1);
      } else if (
        e.key === "ArrowRight" &&
        activeIndex !== null &&
        activeIndex < items.length - 1
      ) {
        onSelectIndex(activeIndex + 1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, activeIndex, items.length, onClose, onSelectIndex]);

  if (!item || activeIndex === null) return null;

  const sizeMb = (item.file.size / (1024 * 1024)).toFixed(1);
  const canPrev = activeIndex > 0;
  const canNext = activeIndex < items.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${item.title}`}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden flex flex-col max-h-[92dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-6 h-6 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-700 font-mono text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums">
              #{activeIndex + 1}
            </span>
            <div className="min-w-0">
              <h3 className="text-[14px] font-semibold text-neutral-900 truncate">
                {item.title}
              </h3>
              <p className="text-[11px] text-neutral-500 font-mono truncate">
                {item.file.name} &bull; {sizeMb} MB
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video preview"
            className="p-1.5 rounded-[4px] text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Video Stage */}
        <div className="bg-black flex items-center justify-center min-h-[260px] max-h-[65dvh] overflow-hidden">
          {videoUrl ? (
            <video
              key={item.id}
              src={videoUrl}
              controls
              autoPlay
              playsInline
              className="w-full max-h-[65dvh] object-contain"
            />
          ) : (
            <div className="py-16 text-neutral-400 flex flex-col items-center gap-2 text-xs">
              <FileVideo className="w-6 h-6" />
              <span>Loading preview...</span>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-4 py-3 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-neutral-600">
            <Clock className="w-3.5 h-3.5 text-neutral-500" />
            <span>Scheduled:</span>
            <LocalTime
              date={item.scheduledAt}
              format="short"
              className="font-medium text-neutral-900"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {items.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => canPrev && onSelectIndex(activeIndex - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[4px] border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => canNext && onSelectIndex(activeIndex + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[4px] border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[4px] bg-neutral-900 text-white font-medium hover:bg-neutral-800 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
