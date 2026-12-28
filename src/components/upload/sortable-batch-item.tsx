"use client";

import React, { useState } from "react";
import { Reorder, useDragControls } from "motion/react";
import toast from "react-hot-toast";
import {
  FileVideo,
  Play,
  Trash2,
  GripVertical,
  Pencil,
  Check,
  X,
  SlidersHorizontal,
  AlertCircle,
} from "lucide-react";
import {
  formatLocalDateTimeInput,
  validateScheduleTimestamp,
} from "@/lib/utils/schedule-bounds";
import type { SocialPlatform } from "@/lib/validation/video-preflight";
import { TagInput } from "@/components/upload/tag-input";
import { HostedUrlField } from "@/components/upload/hosted-url-field";
import { SUPABASE_FREE_FILE_LIMIT_BYTES } from "@/lib/storage/hosted-url";
import {
  resolveBatchItemMetadata,
  type BatchDefaultsConfig,
  type BatchItemBase,
} from "@/lib/batch/metadata-templates";

export type BatchQueueItem = BatchItemBase;

interface SortableBatchItemProps {
  item: BatchQueueItem;
  index: number;
  defaults: BatchDefaultsConfig;
  minAttr: string;
  maxAttr?: string;
  selectedPlatforms?: SocialPlatform[];
  hasInstagramSelected?: boolean;
  hasFacebookSelected?: boolean;
  onTitleChange: (id: string, title: string) => void;
  onDetailsChange: (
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
  ) => void;
  onTimeConfirm: (id: string, isoString: string) => void;
  onRemove: (id: string) => void;
  onPreview: (item: BatchQueueItem) => void;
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
  defaults,
  minAttr,
  maxAttr,
  selectedPlatforms = [],
  hasInstagramSelected = false,
  hasFacebookSelected = false,
  onTitleChange,
  onDetailsChange,
  onTimeConfirm,
  onRemove,
  onPreview,
}) => {
  const dragControls = useDragControls();
  const [isEditingTime, setIsEditingTime] = useState(false);
  const [draftTimeValue, setDraftTimeValue] = useState("");
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const hasCustomDetails = Boolean(
    item.hook?.trim() ||
    item.customDescription?.trim() ||
    (item.customTags && item.customTags.length > 0) ||
    item.hostedVideoUrl ||
    item.pendingHostedUrl?.trim()
  );
  const hasMetaSelected = hasInstagramSelected || hasFacebookSelected;
  const exceedsStorageFreeLimit =
    hasMetaSelected && item.file.size > SUPABASE_FREE_FILE_LIMIT_BYTES;
  const resolvedPreview = resolveBatchItemMetadata(item, index, defaults);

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
    const check = validateScheduleTimestamp(item.scheduledAt, selectedPlatforms);
    if (!check.valid) {
      setDraftTimeValue(check.earliestValidLocalInput);
    } else {
      const current = new Date(item.scheduledAt);
      setDraftTimeValue(
        !isNaN(current.getTime()) ? formatLocalDateTimeInput(current) : minAttr
      );
    }
    setIsEditingTime(true);
  };

  const confirmTime = () => {
    const check = validateScheduleTimestamp(draftTimeValue, selectedPlatforms);
    if (!check.valid) {
      toast.error(check.error || "Please choose a valid future release date and time.");
      return;
    }

    onTimeConfirm(item.id, new Date(draftTimeValue).toISOString());
    setIsEditingTime(false);
    toast.success("Custom release time confirmed.");
  };

  const itemScheduleCheck = validateScheduleTimestamp(item.scheduledAt, selectedPlatforms);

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
      className="relative p-3 rounded-[6px] bg-white border border-neutral-200 flex flex-col gap-2.5 hover:border-neutral-300 transition-colors"
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 w-full">
        {/* Left: Queue Index, File Icon & Editable Title */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 w-full">
          <span className="w-6 h-6 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-600 font-mono text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums">
            #{index + 1}
          </span>

          <button
            type="button"
            onClick={() => onPreview(item)}
            title="Preview video"
            aria-label={`Preview ${item.title}`}
            className="group w-8 h-8 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-700 hover:bg-neutral-900 hover:border-neutral-900 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <FileVideo className="w-4 h-4 group-hover:hidden" strokeWidth={1.65} />
            <Play className="w-3.5 h-3.5 hidden group-hover:block fill-current" />
          </button>

          <div className="min-w-0 flex-1 space-y-0.5">
            <input
              type="text"
              maxLength={150}
              value={item.title}
              onChange={(e) => onTitleChange(item.id, e.target.value)}
              className="w-full text-[13px] font-semibold text-neutral-900 bg-transparent border-b border-transparent hover:border-neutral-200 focus:border-neutral-900 outline-none py-0.5 truncate"
            />
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 font-mono tabular-nums">
              <span className="truncate">
                {item.file.name} • {formatFileSize(item.file.size)}
              </span>
              {exceedsStorageFreeLimit && (
                <button
                  type="button"
                  onClick={() => setIsDetailsOpen(true)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border font-sans text-[10px] font-medium shrink-0 cursor-pointer ${
                    item.hostedVideoUrl
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                  }`}
                  title="Hosted Video URL required/recommended for >50 MB Instagram & Facebook uploads"
                >
                  {!item.hostedVideoUrl && (
                    <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                  )}
                  <span>
                    {item.hostedVideoUrl
                      ? "Hosted URL Ready"
                      : item.pendingHostedUrl?.trim()
                        ? ">50 MB • Unverified URL"
                        : ">50 MB • Add Hosted URL"}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Manual Time Editor + Delete + Drag Handle */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 self-end sm:self-center max-w-full">
          {isEditingTime ? (
            <div className="flex flex-wrap items-center gap-1 bg-neutral-50 border border-neutral-200 rounded-[4px] p-1 max-w-full">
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
                className="bg-white text-neutral-900 text-[11.5px] border border-neutral-200 rounded-[4px] px-2 py-1 outline-none focus:border-neutral-900 tabular-nums max-w-full min-w-0"
                autoFocus
              />
              <button
                type="button"
                onClick={confirmTime}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Confirm release time"
                aria-label="Confirm release time"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2.25} />
              </button>
              <button
                type="button"
                onClick={() => setIsEditingTime(false)}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-500 hover:text-neutral-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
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
                  className={`text-[11.5px] font-medium block tabular-nums ${
                    !itemScheduleCheck.valid ? "text-rose-600" : "text-neutral-900"
                  }`}
                >
                  {formattedDropTime}
                </span>
                <span
                  className={`text-[9.5px] uppercase font-semibold ${
                    !itemScheduleCheck.valid
                      ? "text-rose-600"
                      : item.isCustomTime
                      ? "text-amber-600"
                      : "text-apple-blue"
                  }`}
                >
                  {!itemScheduleCheck.valid
                    ? itemScheduleCheck.isPast
                      ? "Past Time!"
                      : `Needs ≥${itemScheduleCheck.minMinutesRequired}m`
                    : item.isCustomTime
                    ? "Custom Time"
                    : "Scheduled"}
                </span>
              </div>

              <button
                type="button"
                onClick={startEditingTime}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] border border-transparent hover:border-neutral-200 hover:bg-neutral-100 flex items-center justify-center text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer"
                title="Edit release time manually"
                aria-label="Edit release time manually"
              >
                <Pencil className="w-3.5 h-3.5" strokeWidth={1.65} />
              </button>
            </div>
          )}

          {/* Edit Per-Item Details Drawer Toggle */}
          <button
            type="button"
            onClick={() => setIsDetailsOpen((v) => !v)}
            className={`relative w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer ${isDetailsOpen
                ? "bg-neutral-900 border-neutral-900 text-white"
                : "border-transparent hover:border-neutral-200 hover:bg-neutral-100 text-neutral-500 hover:text-neutral-900"
              }`}
            title="Edit hook, description, and episode tags"
            aria-label="Edit item details"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.65} />
            {hasCustomDetails && !isDetailsOpen && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-neutral-900 ring-2 ring-white" />
            )}
          </button>

          {/* Delete Button */}
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] border border-transparent hover:border-rose-200 hover:bg-rose-50 flex items-center justify-center text-neutral-400 hover:text-rose-600 transition-colors cursor-pointer"
            title="Remove from batch"
            aria-label="Remove from batch"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.65} />
          </button>

          {/* Drag Handle (right beside Delete button) */}
          <div
            onPointerDown={(e) => dragControls.start(e)}
            style={{ touchAction: "none" }}
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-[4px] border border-transparent hover:border-neutral-200 hover:bg-neutral-100 flex items-center justify-center text-neutral-400 hover:text-neutral-900 cursor-grab active:cursor-grabbing transition-colors"
            title="Drag to reorder queue"
            aria-label="Drag to reorder queue"
          >
            <GripVertical className="w-4 h-4" strokeWidth={1.75} />
          </div>
        </div>
      </div>

      {/* Expandable Per-Item Metadata Drawer */}
      {isDetailsOpen && (
        <div className="pt-2.5 mt-0.5 border-t border-neutral-200 space-y-3 bg-neutral-50/70 -mx-3 -mb-3 px-3 py-3 rounded-b-[6px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-700">
                1-Line Opening Hook (replaces {"{{hook}}"})
              </label>
              <input
                type="text"
                maxLength={300}
                value={item.hook || ""}
                onChange={(e) => onDetailsChange(item.id, { hook: e.target.value })}
                placeholder="Wait until the end to see why..."
                className="w-full bg-white border border-neutral-200 rounded-[4px] px-2.5 py-1.5 text-[12px] text-neutral-900 outline-none focus:border-neutral-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-700">
                Custom Description Override (optional)
              </label>
              <textarea
                rows={2}
                maxLength={5000}
                value={item.customDescription || ""}
                onChange={(e) =>
                  onDetailsChange(item.id, { customDescription: e.target.value })
                }
                placeholder="Leave blank to use Shared Description Template"
                className="w-full bg-white border border-neutral-200 rounded-[4px] px-2.5 py-1.5 text-[12px] text-neutral-900 outline-none focus:border-neutral-900"
              />
            </div>
          </div>

          <TagInput
            tags={item.customTags || []}
            onChange={(nextTags) => onDetailsChange(item.id, { customTags: nextTags })}
            maxTotalChars={300}
          />

          {hasMetaSelected && (
            <HostedUrlField
              compact
              verifiedUrl={item.hostedVideoUrl}
              rawInputUrl={item.pendingHostedUrl ?? item.hostedVideoUrl ?? ""}
              onRawInputChange={(raw) =>
                onDetailsChange(item.id, { pendingHostedUrl: raw, hostedUrlError: null })
              }
              onVerifiedUrlChange={(url) =>
                onDetailsChange(item.id, {
                  hostedVideoUrl: url,
                  hostedUrlError: null,
                  ...(url ? { pendingHostedUrl: url } : {}),
                })
              }
              externalError={item.hostedUrlError}
              fileName={exceedsStorageFreeLimit ? item.file.name : undefined}
              fileSizeBytes={exceedsStorageFreeLimit ? item.file.size : undefined}
              hasInstagram={hasInstagramSelected}
              hasFacebook={hasFacebookSelected}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-neutral-500">
            <p className="truncate max-w-[460px]">
              <strong className="text-neutral-700">Final description preview:</strong>{" "}
              {resolvedPreview.description || "(Empty)"}
            </p>
            {hasCustomDetails && (
              <button
                type="button"
                onClick={() =>
                  onDetailsChange(item.id, {
                    hook: "",
                    customDescription: "",
                    customTags: [],
                  })
                }
                className="text-[11px] font-medium text-neutral-700 hover:text-neutral-900 underline cursor-pointer"
              >
                Reset to Batch Defaults
              </button>
            )}
          </div>
        </div>
      )}
    </Reorder.Item>
  );
};
