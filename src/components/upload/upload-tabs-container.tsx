"use client";

import React, { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { UploadWizard } from "@/components/upload/upload-wizard";
import { BatchUploadWizard } from "@/components/upload/batch-upload-wizard";
import { DraftsPanel } from "@/components/upload/drafts-panel";
import { retryErroredChannelPlaylists } from "@/lib/youtube/playlist-cache";
import type { SocialAccount, VideoDraft } from "@/types/database";
import { UploadCloud, Layers, Bookmark } from "lucide-react";

interface UploadTabsContainerProps {
  channels: SocialAccount[];
  initialDrafts?: VideoDraft[];
  initialDraftId?: string | null;
  initialDraftMissing?: boolean;
}

export const UploadTabsContainer: React.FC<UploadTabsContainerProps> = ({
  channels,
  initialDrafts = [],
  initialDraftId = null,
  initialDraftMissing = false,
}) => {
  const initialMatchedDraft = initialDraftId
    ? initialDrafts.find((d) => d.id === initialDraftId) ?? null
    : null;
  const initialIsBatch = initialMatchedDraft?.draft_type === "batch";

  const nextLoadKeyRef = useRef(2);
  const handledDeepLinkRef = useRef(false);

  const [activeTab, setActiveTab] = useState<"single" | "batch" | "drafts">(
    initialIsBatch ? "batch" : "single"
  );
  const [hasMountedBatch, setHasMountedBatch] = useState(Boolean(initialIsBatch));
  const [drafts, setDrafts] = useState<VideoDraft[]>(initialDrafts);

  useEffect(() => {
    setDrafts(initialDrafts);
  }, [initialDrafts]);
  const [draftToLoad, setDraftToLoad] = useState<{
    draft: VideoDraft;
    key: number;
  } | null>(
    initialMatchedDraft && !initialIsBatch
      ? { draft: initialMatchedDraft, key: 1 }
      : null
  );
  const [batchDraftToLoad, setBatchDraftToLoad] = useState<{
    draft: VideoDraft;
    key: number;
  } | null>(
    initialMatchedDraft && initialIsBatch
      ? { draft: initialMatchedDraft, key: 1 }
      : null
  );

  useEffect(() => {
    if (handledDeepLinkRef.current) return;
    if (!initialMatchedDraft && !initialDraftMissing) return;
    handledDeepLinkRef.current = true;

    if (initialMatchedDraft) {
      if (initialMatchedDraft.draft_type === "batch") {
        toast.success(`Restored batch draft "${initialMatchedDraft.title}".`);
      } else {
        toast.success(
          `Loaded draft "${initialMatchedDraft.title}" into Single Distribution.`
        );
      }
    } else if (initialDraftMissing) {
      toast.error(
        "Draft link could not be loaded — it may have been deleted, already scheduled, or belong to another account."
      );
    }

    if (typeof window !== "undefined" && window.location.search.includes("draft=")) {
      window.history.replaceState(null, "", "/upload");
    }
  }, [initialMatchedDraft, initialDraftMissing]);

  useEffect(() => {
    if (activeTab === "single" || activeTab === "batch") {
      const youtubeIds = channels
        .filter((c) => c.platform === "youtube" && c.is_active)
        .map((c) => c.id);
      retryErroredChannelPlaylists(youtubeIds);
    }
  }, [activeTab, channels]);

  const openBatchTab = () => {
    setHasMountedBatch(true);
    setActiveTab("batch");
  };

  const upsertDraft = (saved: VideoDraft) => {
    setDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)]);
  };

  const handleLoadDraft = (draft: VideoDraft) => {
    const key = nextLoadKeyRef.current++;
    setDraftToLoad({ draft, key });
    setActiveTab("single");
    toast.success(`Loaded draft "${draft.title}" into Single Distribution.`);
  };

  const handleLoadBatchDraft = (draft: VideoDraft) => {
    const key = nextLoadKeyRef.current++;
    setHasMountedBatch(true);
    setBatchDraftToLoad({ draft, key });
    setActiveTab("batch");
    toast.success(`Restored batch draft "${draft.title}".`);
  };

  const handleDraftDeleted = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
  };

  return (
    <div className="space-y-5">
      {/* Minimalist Segmented Tab Switcher */}
      <div className="flex items-center justify-center sm:justify-start overflow-x-auto pb-0.5">
        <div className="inline-flex items-center bg-neutral-100 p-1 rounded-[6px] border border-neutral-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("single")}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === "single"
                ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Single Distribution</span>
          </button>

          <button
            type="button"
            onClick={openBatchTab}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === "batch"
                ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batch Queue (Staggered)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("drafts")}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === "drafts"
                ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved Drafts</span>
            {drafts.length > 0 && (
              <span className="px-1.5 py-0.2 text-[10px] font-mono rounded-[3px] bg-neutral-200/80 text-neutral-700 tabular-nums">
                {drafts.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Preserve active Single & Batch state across tab switches without SSR mismatch */}
      <div className={activeTab === "single" ? "" : "hidden"}>
        <UploadWizard
          channels={channels}
          draftToLoad={draftToLoad}
          onDraftSaved={upsertDraft}
          onOpenDrafts={() => setActiveTab("drafts")}
        />
      </div>

      {hasMountedBatch && (
        <div className={activeTab === "batch" ? "" : "hidden"}>
          <BatchUploadWizard
            channels={channels}
            draftToLoad={batchDraftToLoad}
            onDraftSaved={upsertDraft}
            onDraftDeleted={handleDraftDeleted}
            onOpenDrafts={() => setActiveTab("drafts")}
          />
        </div>
      )}

      {activeTab === "drafts" && (
        <DraftsPanel
          drafts={drafts}
          onLoadDraft={handleLoadDraft}
          onLoadBatchDraft={handleLoadBatchDraft}
          onDraftDeleted={handleDraftDeleted}
          onStartNewUpload={() => setActiveTab("single")}
        />
      )}
    </div>
  );
};
