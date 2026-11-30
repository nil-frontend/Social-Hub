"use client";

import React, { useState } from "react";
import { Reorder, useDragControls } from "motion/react";
import toast from "react-hot-toast";
import {
  FileVideo,
  Trash2,
  GripVertical,
  Pencil,
  Check,
  X,
} from "lucide-react";
import { formatLocalDateTimeInput } from "@/lib/utils/schedule-bounds";

export interface BatchQueueItem {
  id: string;
  file: File;
  title: string;
  scheduledAt: string; // ISO 8601
  isCustomTime?: boolean;
}

interface SortableBatchItemProps {
  item: BatchQueueItem;
  index: number;
  minAttr: string;
  maxAttr?: string;
  hasFacebookLimit: boolean;
  onTitleChange: (id: string, title: string) => void;
  onTimeConfirm: (id: string, isoString: string) => void;
  onRemove: (id: string) => void;
}

const SPRING_TRANSITION = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.75,
};

export const SortableBatchItem: React.FC<SortableBatchItemProps> = ({
  item,
  index,
  minAttr,
  maxAttr,
  hasFacebookLimit,
  onTitleChange,
  onTimeConfirm,
  onRemove,
}) => {
  const dragControls = useDragControls();
  const [isEditingTime, setIsEditingTime] = useState(false);
  const [draftTimeValue, setDraftTimeValue] = useState("");

  const dropDate = new Date(item.scheduledAt);
  const formattedDropTime = !isNaN(dropDate.getTime())
    ? dropDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Invalid time";

  const formatFileSize = (bytes: number) => {
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  };

  const startEditingTime = () => {
    const current = new Date(item.scheduledAt);
    setDraftTimeValue(
      !isNaN(current.getTime()) ? formatLocalDateTimeInput(current) : minAttr
    );
    setIsEditingTime(true);
  };

  const confirmTime = () => {
    if (!draftTimeValue) {
      toast.error("Please select a release date and time.");
      return;
    }

    const parsed = new Date(draftTimeValue);
    if (isNaN(parsed.getTime())) {
      toast.error("Invalid date and time.");
      return;
    }

    const diffMs = parsed.getTime() - Date.now();
    if (diffMs <= 0) {
      toast.error("Scheduled release time must be in the future.");
      return;
    }

    if (hasFacebookLimit) {
      if (diffMs < 10 * 60 * 1000) {
        toast.error("Facebook requires scheduled videos to be at least 10 minutes ahead.");
        return;
      }
      if (diffMs > 30 * 24 * 60 * 60 * 1000) {
        toast.error("Facebook native scheduling supports up to 30 days ahead.");
        return;
      }
    }

    onTimeConfirm(item.id, parsed.toISOString());
    setIsEditingTime(false);
    toast.success("Custom release time confirmed.");
  };

  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={dragControls}
      layout="position"
      transition={SPRING_TRANSITION}
      whileDrag={{
        scale: 1.015,
        boxShadow: "0 12px 28px rgba(17, 24, 39, 0.12)",
        borderColor: "#111827",
        zIndex: 30,
      }}
      className="relative p-3 rounded-[6px] bg-white border border-neutral-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:border-neutral-300 transition-colors"
    >
      {/* Left: Queue Index, File Icon & Editable Title */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1 w-full">
        <span className="w-6 h-6 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-600 font-mono text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums">
          #{index + 1}
        </span>

        <div className="w-8 h-8 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-700 flex items-center justify-center shrink-0">
          <FileVideo className="w-4 h-4" strokeWidth={1.65} />
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <input
            type="text"
            value={item.title}
            onChange={(e) => onTitleChange(item.id, e.target.value)}
            className="w-full text-[13px] font-semibold text-neutral-900 bg-transparent border-b border-transparent hover:border-neutral-200 focus:border-neutral-900 outline-none py-0.5 truncate"
          />
          <p className="text-[11px] text-neutral-500 font-mono truncate tabular-nums">
            {item.file.name} • {formatFileSize(item.file.size)}
          </p>
        </div>
      </div>

      {/* Right: Manual Time Editor + Delete + Drag Handle */}
      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
        {isEditingTime ? (
          <div className="flex items-center gap-1 bg-neutral-50 border border-neutral-200 rounded-[4px] p-1">
            <input
              type="datetime-local"
              min={minAttr}
              max={maxAttr}
              value={draftTimeValue}
              onChange={(e) => setDraftTimeValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirmTime();
                } else if (e.key === "Escape") {
                  setIsEditingTime(false);
                }
              }}
              className="bg-white text-neutral-900 text-[11.5px] border border-neutral-200 rounded-[4px] px-2 py-1 outline-none focus:border-neutral-900 tabular-nums"
              autoFocus
            />
            <button
              type="button"
              onClick={confirmTime}
              className="w-7 h-7 rounded-[4px] bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Confirm release time"
              aria-label="Confirm release time"
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              onClick={() => setIsEditingTime(false)}
              className="w-7 h-7 rounded-[4px] bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-500 hover:text-neutral-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Cancel time edit"
              aria-label="Cancel time edit"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 mr-1">
            <div className="text-right">
              <span
                suppressHydrationWarning
                className="text-[11.5px] font-medium text-neutral-900 block tabular-nums"
              >
                {formattedDropTime}
              </span>
              <span
                className={`text-[9.5px] uppercase font-semibold ${
                  item.isCustomTime ? "text-amber-600" : "text-apple-blue"
                }`}
              >
                {item.isCustomTime ? "Custom Time" : "Scheduled"}
              </span>
            </div>

            <button
              type="button"
              onClick={startEditingTime}
              className="w-7 h-7 rounded-[4px] border border-transparent hover:border-neutral-200 hover:bg-neutral-100 flex items-center justify-center text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer"
              title="Edit release time manually"
              aria-label="Edit release time manually"
            >
              <Pencil className="w-3.5 h-3.5" strokeWidth={1.65} />
            </button>
          </div>
        )}

        {/* Delete Button */}
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          className="w-7 h-7 rounded-[4px] border border-transparent hover:border-rose-200 hover:bg-rose-50 flex items-center justify-center text-neutral-400 hover:text-rose-600 transition-colors cursor-pointer"
          title="Remove from batch"
          aria-label="Remove from batch"
        >
          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.65} />
        </button>

        {/* Drag Handle (right beside Delete button) */}
        <div
          onPointerDown={(e) => dragControls.start(e)}
          style={{ touchAction: "none" }}
          className="w-7 h-7 rounded-[4px] border border-transparent hover:border-neutral-200 hover:bg-neutral-100 flex items-center justify-center text-neutral-400 hover:text-neutral-900 cursor-grab active:cursor-grabbing transition-colors"
          title="Drag to reorder queue"
          aria-label="Drag to reorder queue"
        >
          <GripVertical className="w-4 h-4" strokeWidth={1.75} />
        </div>
      </div>
    </Reorder.Item>
  );
};
