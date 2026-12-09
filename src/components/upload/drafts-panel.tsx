"use client";

import React, { useState } from "react";
import toast from "react-hot-toast";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { LocalTime } from "@/components/ui/local-time";
import { deleteVideoDraft } from "@/app/actions/drafts";
import { formatBytes } from "@/lib/utils";
import type { VideoDraft } from "@/types/database";
import {
  Bookmark,
  Clock,
  Eye,
  FileVideo,
  Loader2,
  Pencil,
  Trash2,
  UploadCloud,
  Tag as TagIcon,
} from "lucide-react";

interface DraftsPanelProps {
  drafts: VideoDraft[];
  onLoadDraft: (draft: VideoDraft) => void;
  onDraftDeleted: (draftId: string) => void;
  onStartNewUpload: () => void;
}

export const DraftsPanel: React.FC<DraftsPanelProps> = ({
  drafts,
  onLoadDraft,
  onDraftDeleted,
  onStartNewUpload,
}) => {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (draft: VideoDraft) => {
    if (deletingId) return;
    setDeletingId(draft.id);
    try {
      const ok = await deleteVideoDraft(draft.id);
      if (ok) {
        onDraftDeleted(draft.id);
        toast.success(`Deleted draft "${draft.title}".`);
      } else {
        toast.error("Failed to delete draft.");
      }
    } catch {
      toast.error("Failed to delete draft.");
    } finally {
      setDeletingId(null);
    }
  };

  if (drafts.length === 0) {
    return (
      <AppleCard
        variant="canvas"
        className="p-8 sm:p-10 text-center flex flex-col items-center space-y-3 shadow-apple-soft"
      >
        <div className="w-12 h-12 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-500 flex items-center justify-center">
          <Bookmark className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-md">
          <h3 className="text-[16px] font-semibold text-neutral-900">
            No saved drafts yet
          </h3>
          <p className="text-[13px] text-neutral-500 leading-relaxed">
            Click <strong>Save Draft</strong> in Single Distribution or{" "}
            <strong>Save Drafts</strong> in Bulk Upload to store titles, tags,
            descriptions, and release times for later editing.
          </p>
        </div>
        <AppleButton type="button" onClick={onStartNewUpload} className="mt-1">
          <UploadCloud className="w-4 h-4 mr-1.5" />
          <span>Start a Distribution</span>
        </AppleButton>
      </AppleCard>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight text-apple-ink">
            Saved Drafts ({drafts.length})
          </h2>
          <p className="text-xs text-apple-ink-muted">
            Resume editing titles, tags, descriptions, or scheduled times and re-attach your local video file to upload.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {drafts.map((draft) => {
          const isDeleting = deletingId === draft.id;
          const tags = Array.isArray(draft.tags) ? draft.tags : [];

          return (
            <AppleCard
              key={draft.id}
              variant="canvas"
              className="p-4 sm:p-5 shadow-apple-soft flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[14.5px] font-semibold text-apple-ink truncate max-w-full">
                    {draft.title || "Untitled Draft"}
                  </h3>
                  <AppleBadge size="sm" variant="neutral">
                    <Eye className="w-3 h-3 mr-1" />
                    <span className="capitalize">
                      {draft.privacy_status || "public"}
                    </span>
                  </AppleBadge>
                  {draft.scheduled_publish_at && (
                    <AppleBadge size="sm" variant="warning">
                      <Clock className="w-3 h-3 mr-1" />
                      <LocalTime date={draft.scheduled_publish_at} format="short" />
                    </AppleBadge>
                  )}
                </div>

                {draft.description && (
                  <p className="text-[12.5px] text-apple-ink-muted line-clamp-2">
                    {draft.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-apple-ink-muted">
                  {draft.original_filename && (
                    <span className="inline-flex items-center gap-1 font-mono bg-neutral-100 border border-neutral-200 px-2 py-0.5 rounded-[4px] text-neutral-700 max-w-full truncate">
                      <FileVideo className="w-3 h-3 shrink-0" />
                      <span className="truncate">{draft.original_filename}</span>
                      {typeof draft.file_size_bytes === "number" &&
                        draft.file_size_bytes > 0 && (
                          <span className="shrink-0">
                            ({formatBytes(draft.file_size_bytes)})
                          </span>
                        )}
                    </span>
                  )}

                  {tags.length > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <TagIcon className="w-3 h-3" />
                      <span>
                        {tags.length} tag{tags.length === 1 ? "" : "s"}
                      </span>
                    </span>
                  )}

                  <span>
                    Updated <LocalTime date={draft.updated_at} format="short" />
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 justify-end">
                <AppleButton
                  type="button"
                  size="sm"
                  onClick={() => onLoadDraft(draft)}
                  disabled={isDeleting}
                >
                  <Pencil className="w-3.5 h-3.5 mr-1" />
                  <span>Continue Editing</span>
                </AppleButton>

                <button
                  type="button"
                  onClick={() => handleDelete(draft)}
                  disabled={isDeleting}
                  title="Delete draft"
                  aria-label={`Delete ${draft.title}`}
                  className="p-2 rounded-[4px] border border-neutral-200 text-neutral-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isDeleting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </AppleCard>
          );
        })}
      </div>
    </div>
  );
};
