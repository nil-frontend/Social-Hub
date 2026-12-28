"use client";

import React, { useState, useTransition, useRef, useEffect } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { AppleInput, AppleTextarea } from "@/components/ui/apple/input";
import { VideoDropzone, type VideoMetadata } from "@/components/upload/video-dropzone";
import { ThumbnailPicker } from "@/components/upload/thumbnail-picker";
import { TagInput } from "@/components/upload/tag-input";
import { SchedulePicker } from "@/components/upload/schedule-picker";
import { HostedUrlField } from "@/components/upload/hosted-url-field";
import { YouTubePlaylistPicker } from "@/components/upload/youtube-playlist-picker";
import { UploadProgressModal } from "@/components/upload/upload-progress-modal";
import { DistributeConfirmModal } from "@/components/upload/distribute-confirm-modal";
import { AIMetadataModal } from "@/components/upload/ai-metadata-modal";
import { SUPABASE_FREE_FILE_LIMIT_BYTES } from "@/lib/storage/hosted-url";
import {
  formatMetaPlatformsLabel,
  verifyHostedVideoUrlClient,
} from "@/lib/storage/validate-hosted-url-client";
import { showPublishGraceToast, showScheduledUndoToast } from "@/components/ui/undo-toast";
import { YOUTUBE_CATEGORIES } from "@/lib/youtube/categories";
import { saveVideoDraft } from "@/app/actions/drafts";
import { cancelScheduledDropAction } from "@/app/actions/calendar";
import { regenerateTagsAction } from "@/app/actions/ai";
import {
  dispatchMultiChannelUpload,
  type ChannelUploadProgress
} from "@/lib/youtube/dispatcher";
import { validateScheduleTimestamp } from "@/lib/utils/schedule-bounds";
import { validatePreflightSync, type SocialPlatform } from "@/lib/validation/video-preflight";
import {
  formatClientActionError,
  isStaleDeploymentError,
  STALE_DEPLOY_MESSAGE,
} from "@/lib/utils/server-action-error";
import type { SocialAccount, VideoDraft } from "@/types/database";
import { Check, Calendar, Plus, UploadCloud, Bookmark, CheckCircle2, AlertCircle, AlertTriangle, Sparkles, Loader2, Link2 } from "lucide-react";

interface UploadWizardProps {
  channels: SocialAccount[];
  draftToLoad?: { draft: VideoDraft; key: number } | null;
  onDraftSaved?: (draft: VideoDraft) => void;
  onOpenDrafts?: () => void;
}

export const UploadWizard: React.FC<UploadWizardProps> = ({
  channels,
  draftToLoad,
  onDraftSaved,
  onOpenDrafts,
}) => {
  const [isSavingDraft, startDraftTransition] = useTransition();
  const [isDispatching, setIsDispatching] = useState(false);
  const [isGracePending, setIsGracePending] = useState(false);
  const graceCancelRef = useRef<(() => void) | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);

  useEffect(() => {
    return () => {
      graceCancelRef.current?.();
    };
  }, []);
  const [isProgressModalOpen, setIsProgressModalOpen] = useState(false);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isGeneratingTags, setIsGeneratingTags] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, ChannelUploadProgress>>({});

  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(
    channels.filter((c) => c.is_active).map((c) => c.id)
  );
  const [platformFilter, setPlatformFilter] = useState<"all" | "youtube" | "facebook" | "instagram">("all");

  const filteredChannels = channels.filter((c) => {
    if (platformFilter === "all") return true;
    return c.platform === platformFilter;
  });

  const selectPlatformChannels = (platform: "youtube" | "facebook" | "instagram") => {
    const ids = channels.filter((c) => c.platform === platform && c.is_active).map((c) => c.id);
    setSelectedChannelIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadata | null>(null);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);

  // Form Fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState("22"); // People & Blogs
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("public");
  const [madeForKids, setMadeForKids] = useState(false);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDateTime, setScheduledDateTime] = useState("");
  const [hostedVideoUrl, setHostedVideoUrl] = useState<string | undefined>(undefined);
  const [rawHostedUrlInput, setRawHostedUrlInput] = useState("");
  const [isAutoVerifyingUrl, setIsAutoVerifyingUrl] = useState(false);
  const [autoVerifyUrlError, setAutoVerifyUrlError] = useState<string | null>(null);
  const [showOptionalHostedUrl, setShowOptionalHostedUrl] = useState(false);
  const [youtubePlaylistByChannel, setYoutubePlaylistByChannel] = useState<Record<string, string>>({});

  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
  const lastLoadedDraftKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (!draftToLoad) return;
    if (lastLoadedDraftKeyRef.current === draftToLoad.key) return;
    lastLoadedDraftKeyRef.current = draftToLoad.key;

    const { draft } = draftToLoad;

    setCurrentDraftId(draft.id);
    setTitle(draft.title || "");
    setDescription(draft.description || "");
    setTags(Array.isArray(draft.tags) ? draft.tags : []);
    setCategoryId(draft.category_id || "22");
    setPrivacyStatus(draft.privacy_status || "public");
    setMadeForKids(Boolean(draft.made_for_kids));
    setIsScheduled(Boolean(draft.scheduled_publish_at));
    setScheduledDateTime(draft.scheduled_publish_at || "");

    setVideoFile(null);
    setVideoMetadata(null);
    setThumbnailFile(null);
    setHostedVideoUrl(undefined);
    setRawHostedUrlInput("");
    setAutoVerifyUrlError(null);
    setShowOptionalHostedUrl(false);
    setYoutubePlaylistByChannel({});

    setDraftNotice(
      draft.original_filename
        ? `Resumed draft (${draft.original_filename}). Re-select the local video file above to distribute.`
        : "Draft loaded! Re-attach your video file above when ready to distribute."
    );
  }, [draftToLoad]);

  const selectedPlatforms = Array.from(
    new Set(
      channels
        .filter((c) => selectedChannelIds.includes(c.id))
        .map((c) => c.platform as SocialPlatform)
    )
  );

  const preflight =
    videoFile && selectedPlatforms.length > 0
      ? validatePreflightSync({
        file: videoFile,
        metadata: videoMetadata,
        platforms: selectedPlatforms,
        isScheduled,
        scheduledDateTime,
      })
      : null;

  const hasBlockingPreflightError = Boolean(preflight && !preflight.valid);

  const toggleChannel = (channelId: string) => {
    if (isDispatching) return;
    const target = channels.find((c) => c.id === channelId);
    if (target && !target.is_active && !selectedChannelIds.includes(channelId)) {
      toast.error(`"${target.account_name}" is disconnected. Reconnect it in Channels first.`);
      return;
    }
    setSelectedChannelIds((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId]
    );
  };

  const selectAllChannels = () => {
    if (isDispatching) return;
    setSelectedChannelIds(channels.filter((c) => c.is_active).map((c) => c.id));
  };

  const deselectAllChannels = () => {
    if (isDispatching) return;
    setSelectedChannelIds([]);
  };

  const handleVideoSelect = (file: File, meta: VideoMetadata) => {
    setVideoFile(file);
    setVideoMetadata(meta);
    setHostedVideoUrl(undefined);
    setRawHostedUrlInput("");
    setAutoVerifyUrlError(null);
    setShowOptionalHostedUrl(false);
    if (!title) {
      const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
      setTitle(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
    }
  };

  const handleVideoRemove = () => {
    setVideoFile(null);
    setVideoMetadata(null);
    setHostedVideoUrl(undefined);
    setRawHostedUrlInput("");
    setAutoVerifyUrlError(null);
    setShowOptionalHostedUrl(false);
  };

  const handleSaveDraft = () => {
    if (!title) return;
    startDraftTransition(async () => {
      try {
        const res = await saveVideoDraft({
          id: currentDraftId || undefined,
          title,
          description,
          tags,
          category_id: categoryId,
          privacy_status: privacyStatus,
          made_for_kids: madeForKids,
          scheduled_publish_at: isScheduled && scheduledDateTime ? scheduledDateTime : null,
          original_filename: videoFile?.name || null,
          file_size_bytes: videoFile ? videoFile.size : null,
        });

        if (res.error) {
          if (res.notFound) setCurrentDraftId(null);
          setDraftNotice(`Error: ${res.error}`);
          toast.error(res.error);
        } else {
          if (res.draftId) setCurrentDraftId(res.draftId);
          if (res.draft) onDraftSaved?.(res.draft);
          setDraftNotice("Draft saved to workspace.");
          toast.success("Draft saved to workspace.");
          setTimeout(() => setDraftNotice(null), 4000);
        }
      } catch (err) {
        const msg = formatClientActionError(err, "Failed to save draft.");
        setDraftNotice(`Error: ${msg}`);
        toast.error(msg);
      }
    });
  };

  const handleAutoGenerateTags = async () => {
    if (!title.trim()) {
      toast.error("Enter a video title first to auto-generate tags.");
      return;
    }
    setIsGeneratingTags(true);
    try {
      const res = await regenerateTagsAction(title, description);
      if (res.success && res.data) {
        setTags(res.data);
        toast.success(`Generated ${res.data.length} search tags.`);
      } else if (res.suggestSettingsKey) {
        toast.custom(
          (t) => (
            <div className="pointer-events-auto max-w-sm w-full bg-white border border-rose-200 rounded-[8px] shadow-apple-card p-3.5 text-xs space-y-2">
              <div className="flex items-start gap-2 text-rose-800">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <p className="font-medium leading-snug">
                  {res.error || "Gemini API failed. Add your own free API key in Settings."}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => toast.dismiss(t.id)}
                  className="px-2.5 py-1 text-[11.5px] text-neutral-600 hover:text-neutral-900 cursor-pointer"
                >
                  Dismiss
                </button>
                <Link
                  href="/settings"
                  onClick={() => toast.dismiss(t.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-neutral-900 text-white text-[11.5px] font-medium hover:bg-neutral-800"
                >
                  <span>Open Settings</span>
                </Link>
              </div>
            </div>
          ),
          { duration: 7000 }
        );
      } else {
        toast.error(res.error || "Failed to generate tags.");
      }
    } catch (err) {
      toast.error(formatClientActionError(err, "Failed to generate tags."));
    } finally {
      setIsGeneratingTags(false);
    }
  };

  const hasInstagramSelected = selectedPlatforms.includes("instagram");
  const hasFacebookSelected = selectedPlatforms.includes("facebook");
  const hasMetaSelected = hasInstagramSelected || hasFacebookSelected;
  const isOver50Mb = Boolean(videoFile && videoFile.size > SUPABASE_FREE_FILE_LIMIT_BYTES);
  const metaLabel = formatMetaPlatformsLabel(hasInstagramSelected, hasFacebookSelected);

  const handleOpenConfirmModal = async () => {
    if (
      !videoFile ||
      !title ||
      selectedChannelIds.length === 0 ||
      hasBlockingPreflightError ||
      isDispatching ||
      isGracePending ||
      isAutoVerifyingUrl
    ) {
      return;
    }

    if (isScheduled) {
      const schedCheck = validateScheduleTimestamp(scheduledDateTime, selectedPlatforms);
      if (!schedCheck.valid) {
        toast.error(schedCheck.error || "Please choose a valid future release date and time.");
        return;
      }
    }

    const trimmedRaw = rawHostedUrlInput.trim();
    if (hasMetaSelected && trimmedRaw && !hostedVideoUrl) {
      setIsAutoVerifyingUrl(true);
      setAutoVerifyUrlError(null);
      try {
        const res = await verifyHostedVideoUrlClient(trimmedRaw);
        if (res.ok) {
          setHostedVideoUrl(res.normalizedUrl);
          setRawHostedUrlInput(res.normalizedUrl);
          setAutoVerifyUrlError(null);
          toast.success("Hosted Video URL verified automatically.");
        } else {
          setHostedVideoUrl(undefined);
          setAutoVerifyUrlError(res.error);
          toast.error(`Hosted URL verification failed: ${res.error}`);
        }
      } finally {
        setIsAutoVerifyingUrl(false);
      }
    }

    setIsConfirmModalOpen(true);
  };

  const executeDistribute = async (overrideChannels?: SocialAccount[]) => {
    const isRetryOnly = Boolean(overrideChannels && overrideChannels.length > 0);
    if (!videoFile || !title || (!isRetryOnly && selectedChannelIds.length === 0)) return;

    const scheduledTarget = isScheduled && scheduledDateTime ? scheduledDateTime : null;
    setIsDispatching(true);
    setIsProgressModalOpen(true);

    try {
      // 1. Auto-save or update draft in Supabase
      const draftRes = await saveVideoDraft({
        id: currentDraftId || undefined,
        title,
        description,
        tags,
        category_id: categoryId,
        privacy_status: privacyStatus,
        made_for_kids: madeForKids,
        scheduled_publish_at: scheduledTarget,
        original_filename: videoFile.name,
        file_size_bytes: videoFile.size,
      });

      if (draftRes.error || !draftRes.draftId) {
        if (draftRes.notFound) setCurrentDraftId(null);
        const msg = draftRes.error || "Could not prepare video draft for distribution.";
        setDraftNotice(`Error: ${msg}`);
        toast.error(msg);
        setIsProgressModalOpen(false);
        return;
      }

      const draftId = draftRes.draftId;
      setCurrentDraftId(draftId);

      // 2. Select target channels
      const targetChannels = isRetryOnly
        ? overrideChannels!
        : channels.filter((c) => selectedChannelIds.includes(c.id));
      let latestMap: Record<string, ChannelUploadProgress> = {};

      // 3. Launch multi-channel resumable upload pipeline
      await dispatchMultiChannelUpload({
        videoFile,
        thumbnailFile,
        targetChannels,
        metadata: {
          title,
          description,
          tags,
          categoryId,
          privacyStatus,
          madeForKids,
          scheduledPublishAt: scheduledTarget,
          hostedVideoUrl: hostedVideoUrl || null,
          draftId,
          youtubePlaylistByChannel,
        },
        onProgress: (newMap) => {
          latestMap = newMap;
          if (isRetryOnly) {
            setProgressMap((prev) => ({ ...prev, ...newMap }));
          } else {
            setProgressMap(newMap);
          }
        },
      });

      const results = Object.values(latestMap);
      const anySuccess = results.some(
        (item) => item.status === "scheduled" || item.status === "published"
      );

      if (!anySuccess && results.length > 0) {
        toast.error(
          isRetryOnly
            ? "Retried channels still failed. Review the error hint or click Edit & Re-upload."
            : "All selected channels failed to publish. Check details."
        );
        return;
      }

      if (isRetryOnly) {
        toast.success("Retried channels completed!");
        return;
      }

      if (scheduledTarget && draftId) {
        showScheduledUndoToast({
          title: "Scheduled release queued!",
          description: `Scheduled for ${selectedChannelIds.length} ${selectedChannelIds.length === 1 ? "channel" : "channels"
            }. Undo within 10s to cancel.`,
          onUndo: async () => {
            const res = await cancelScheduledDropAction(draftId);
            if (res.success) {
              setIsProgressModalOpen(false);
              return {
                ok: true,
                undoneMessage: "Scheduled release cancelled.",
                warning: res.warning,
              };
            }
            return {
              ok: false,
              error: res.error || "Failed to cancel scheduled release.",
            };
          },
        });
      } else {
        toast.success(scheduledTarget ? "Scheduled release queued!" : "Video distribution finished!");
      }
    } catch (err: unknown) {
      console.error("Distribution failed:", err);
      toast.error(
        isStaleDeploymentError(err)
          ? STALE_DEPLOY_MESSAGE
          : err instanceof Error
          ? err.message
          : "Distribution failed."
      );
    } finally {
      setIsDispatching(false);
    }
  };

  const handleRetryFailedChannels = () => {
    if (isDispatching) return;
    const failedChannelIds = new Set(
      Object.values(progressMap)
        .filter((item) => item.status === "failed")
        .map((item) => item.channelId)
    );
    const failedChannels = channels.filter((c) => failedChannelIds.has(c.id));
    if (failedChannels.length === 0) return;
    void executeDistribute(failedChannels);
  };

  const handleDistribute = () => {
    if (!videoFile || !title || selectedChannelIds.length === 0 || isDispatching || isGracePending) {
      return;
    }

    setIsConfirmModalOpen(false);

    if (!isScheduled) {
      graceCancelRef.current?.();
      setIsGracePending(true);
      graceCancelRef.current = showPublishGraceToast({
        channelCount: selectedChannelIds.length,
        seconds: 8,
        onSendNow: () => {
          graceCancelRef.current = null;
          setIsGracePending(false);
          void executeDistribute();
        },
        onUndo: () => {
          graceCancelRef.current = null;
          setIsGracePending(false);
        },
      });
      return;
    }

    void executeDistribute();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-apple-ink">
            New Video Distribution
          </h2>
          <p className="text-[14px] text-apple-ink-muted">
            Select channels, configure rich metadata, and distribute directly to YouTube.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* AI Content Engine Modal Trigger */}
          <AppleButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setIsAIModalOpen(true)}
            disabled={isDispatching}
            className="bg-purple-50 hover:bg-purple-100/80 text-purple-700 border-purple-200/60 shadow-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-600" />
            <span>Generate with AI</span>
          </AppleButton>

          {/* Save Draft Action */}
          <AppleButton
            variant="secondary"
            size="sm"
            onClick={handleSaveDraft}
            isLoading={isSavingDraft}
            loadingText="Saving Draft..."
            disabled={!title || isDispatching}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>{currentDraftId ? "Update Draft" : "Save Draft"}</span>
          </AppleButton>
        </div>
      </div>

      {draftNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/60 text-xs text-emerald-800 flex flex-wrap items-center justify-between gap-2">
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left 2 Cols: Video Upload & Metadata */}
        <div className="lg:col-span-2 space-y-6">
          {/* Step 1: Video File Dropzone */}
          <section className="space-y-2">
            <h3 className="text-[15px] font-semibold text-apple-ink flex flex-wrap items-center justify-between gap-2">
              <span>1. Video File</span>
              {videoFile && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasMetaSelected && isOver50Mb && !hostedVideoUrl && (
                    <span
                      title={`${metaLabel} video distribution over 50 MB may fail without a verified Hosted Video URL`}
                      className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-[4px] bg-amber-100 text-amber-800 border border-amber-200"
                    >
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>
                        &gt;50 MB &bull; {rawHostedUrlInput.trim() ? "Unverified URL" : "Add Hosted URL"}
                      </span>
                    </span>
                  )}
                  <span className="text-xs text-emerald-600 font-normal">Video Ready</span>
                </div>
              )}
            </h3>
            <VideoDropzone
              selectedFile={videoFile}
              onFileSelect={handleVideoSelect}
              onFileRemove={handleVideoRemove}
              disabled={isDispatching}
            />

            {hasMetaSelected && videoFile && (
              <div id="single-hosted-url-section" className="pt-1">
                {isOver50Mb ||
                hostedVideoUrl ||
                rawHostedUrlInput.trim() ||
                showOptionalHostedUrl ? (
                  <div className="space-y-1.5">
                    <HostedUrlField
                      key={`${videoFile.name}-${videoFile.size}`}
                      verifiedUrl={hostedVideoUrl}
                      onVerifiedUrlChange={(url) => {
                        setHostedVideoUrl(url);
                        if (autoVerifyUrlError) setAutoVerifyUrlError(null);
                      }}
                      rawInputUrl={rawHostedUrlInput}
                      onRawInputChange={(raw) => {
                        setRawHostedUrlInput(raw);
                        if (autoVerifyUrlError) setAutoVerifyUrlError(null);
                      }}
                      externalError={autoVerifyUrlError}
                      fileName={videoFile.name}
                      fileSizeBytes={videoFile.size}
                      hasInstagram={hasInstagramSelected}
                      hasFacebook={hasFacebookSelected}
                      isScheduled={isScheduled}
                    />
                    {!isOver50Mb && !hostedVideoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setRawHostedUrlInput("");
                          setAutoVerifyUrlError(null);
                          setShowOptionalHostedUrl(false);
                        }}
                        className="text-[11px] text-neutral-500 hover:text-neutral-800 underline cursor-pointer"
                      >
                        Hide optional Hosted Video URL
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isDispatching}
                    onClick={() => setShowOptionalHostedUrl(true)}
                    className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-600 hover:text-neutral-900 underline underline-offset-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Optional: Use a Hosted Video URL for {metaLabel}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Step 2: Thumbnail Picker */}
          <section className="space-y-2">
            <h3 className="text-[15px] font-semibold text-apple-ink">
              2. Custom Thumbnail (Optional)
            </h3>
            <ThumbnailPicker
              selectedThumbnail={thumbnailFile}
              onThumbnailSelect={setThumbnailFile}
              onThumbnailRemove={() => setThumbnailFile(null)}
              disabled={isDispatching}
            />
          </section>

          {/* Step 3: Video Details / Metadata Form */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-apple-ink">
                3. Video Details & Optimization
              </h3>
              <button
                type="button"
                onClick={() => setIsAIModalOpen(true)}
                disabled={isDispatching}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-900 bg-white hover:bg-neutral-50 px-2.5 py-1 rounded-[4px] border border-neutral-200 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-purple-600" />
                <span>AI Copilot</span>
              </button>
            </div>

            <AppleCard variant="canvas" className="p-4 sm:p-6 space-y-5 shadow-apple-soft">
              {/* Title */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-medium text-apple-ink">
                      Title <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAIModalOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] text-purple-600 hover:text-purple-800 font-medium hover:underline transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      <span>AI Suggest</span>
                    </button>
                  </div>
                  <span className="text-[11px] text-apple-ink-muted">
                    {title.length}/100
                  </span>
                </div>
                <AppleInput
                  type="text"
                  value={title}
                  maxLength={100}
                  disabled={isDispatching}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter a descriptive video title (required)"
                />
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-medium text-apple-ink">
                      Description
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!description.includes("TIMESTAMPS:")) {
                          setDescription((prev) =>
                            prev
                              ? `${prev}\n\nTIMESTAMPS:\n0:00 - Introduction\n`
                              : `TIMESTAMPS:\n0:00 - Introduction\n`
                          );
                        }
                      }}
                      className="text-[11px] text-apple-blue hover:underline cursor-pointer"
                    >
                      + Add Timestamps
                    </button>
                  </div>
                  <span className="text-[11px] text-apple-ink-muted">
                    {description.length}/5000
                  </span>
                </div>
                <AppleTextarea
                  rows={4}
                  maxLength={5000}
                  value={description}
                  disabled={isDispatching}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell viewers about your video, links, chapters, and credits..."
                />
              </div>

              {/* Rich Tag Chip Input with AI helper */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-apple-ink">Tags & Keywords</span>
                  <button
                    type="button"
                    onClick={handleAutoGenerateTags}
                    disabled={isGeneratingTags || isDispatching}
                    className="inline-flex items-center gap-1 text-[11px] text-purple-600 hover:text-purple-800 font-medium hover:underline transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isGeneratingTags ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5" />
                    )}
                    <span>{isGeneratingTags ? "Generating Tags..." : "AI Auto-Tags"}</span>
                  </button>
                </div>
                <TagInput
                  tags={tags}
                  onChange={setTags}
                  maxTotalChars={500}
                  disabled={isDispatching}
                />
              </div>

              {/* Category, Privacy & COPPA Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {/* Category Selection */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-apple-ink">
                    YouTube Category
                  </label>
                  <select
                    value={categoryId}
                    disabled={isDispatching}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full bg-apple-canvas text-apple-ink text-[14px] border border-apple-hairline rounded-xl px-3.5 py-2.5 outline-none focus:border-apple-blue-focus focus:ring-2 focus:ring-apple-blue/20 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {YOUTUBE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Privacy Visibility */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-apple-ink">
                    Visibility Mode
                  </label>
                  <select
                    value={privacyStatus}
                    disabled={isDispatching}
                    onChange={(e) => setPrivacyStatus(e.target.value as any)}
                    className="w-full bg-apple-canvas text-apple-ink text-[14px] border border-apple-hairline rounded-xl px-3.5 py-2.5 outline-none focus:border-apple-blue-focus focus:ring-2 focus:ring-apple-blue/20 transition-all cursor-pointer disabled:opacity-60"
                  >
                    <option value="public">
                      {isScheduled ? "Public (on release)" : "Public (Everyone can watch)"}
                    </option>
                    <option value="unlisted">
                      {isScheduled ? "Unlisted (on release)" : "Unlisted (Anyone with link)"}
                    </option>
                    <option value="private">Private (Only you)</option>
                  </select>
                  {isScheduled && (
                    <p className="text-[11px] text-apple-blue leading-snug">
                      Scheduled YouTube uploads remain Private until release time, then become Public automatically.
                    </p>
                  )}
                </div>
              </div>

              {/* COPPA Compliance Checkbox */}
              <div className="p-3.5 rounded-xl bg-apple-parchment/60 border border-apple-hairline flex items-start gap-3">
                <input
                  type="checkbox"
                  id="madeForKids"
                  checked={madeForKids}
                  disabled={isDispatching}
                  onChange={(e) => setMadeForKids(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded text-apple-blue focus:ring-apple-blue cursor-pointer shrink-0"
                />
                <div>
                  <label
                    htmlFor="madeForKids"
                    className="text-xs font-medium text-apple-ink cursor-pointer block"
                  >
                    This video is made for kids (COPPA)
                  </label>
                  <p className="text-[11px] text-apple-ink-muted leading-relaxed mt-0.5">
                    Features like personalized ads, comments, and notifications will be turned off on YouTube.
                  </p>
                </div>
              </div>

              {/* Scheduled Release Section */}
              <div className="pt-3 border-t border-apple-divider-soft space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <Calendar className="w-4 h-4 text-apple-blue" />
                    <span className="text-[13px] font-medium text-apple-ink">
                      Schedule for Future Release
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isDispatching}
                    onClick={() => {
                      const next = !isScheduled;
                      setIsScheduled(next);
                      if (next) {
                        const check = validateScheduleTimestamp(
                          scheduledDateTime,
                          selectedPlatforms
                        );
                        if (!scheduledDateTime || !check.valid) {
                          setScheduledDateTime(check.earliestValidIso);
                        }
                      }
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${isScheduled ? "bg-apple-blue" : "bg-apple-hairline"
                      }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${isScheduled ? "translate-x-4" : "translate-x-0"
                        }`}
                    />
                  </button>
                </div>

                {isScheduled && (
                  <SchedulePicker
                    value={scheduledDateTime}
                    onChange={setScheduledDateTime}
                    disabled={isDispatching}
                    selectedPlatforms={selectedPlatforms}
                  />
                )}

                {isScheduled &&
                  hasMetaSelected &&
                  isOver50Mb && (
                    <div
                      className={`p-3 rounded-[6px] border text-xs flex flex-wrap items-center justify-between gap-2 ${
                        hostedVideoUrl
                          ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                          : "bg-amber-50/70 border-amber-200 text-amber-900"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {!hostedVideoUrl ? (
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {hostedVideoUrl
                            ? `Verified Hosted Video URL attached in Step 1 for >50 MB ${metaLabel} scheduling.`
                            : `This video exceeds 50 MB. Verify a Hosted Video URL in Step 1 above for reliable ${metaLabel} distribution.`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          document
                            .getElementById("single-hosted-url-section")
                            ?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        className="text-[11.5px] font-semibold underline cursor-pointer shrink-0"
                      >
                        {hostedVideoUrl ? "Edit URL ↑" : "Add Hosted URL ↑"}
                      </button>
                    </div>
                  )}
              </div>
            </AppleCard>
          </section>

          {/* Bottom Action Bar */}
          <section className="p-4 rounded-[6px] bg-white border border-neutral-200 shadow-apple-soft flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-800 flex items-center justify-center shrink-0">
                <UploadCloud className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[14px] font-semibold text-apple-ink tracking-tight">
                  Ready to Distribute?
                </h4>
                <p className="text-xs text-apple-ink-muted">
                  {!videoFile
                    ? "Drop a video file above to start."
                    : !title
                      ? "Enter a video title to proceed."
                      : selectedChannelIds.length === 0
                        ? "Select target channels."
                        : `Ready to distribute to ${selectedChannelIds.length} channel${selectedChannelIds.length !== 1 ? "s" : ""
                        }.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
              <AppleButton
                type="button"
                variant="secondary"
                size="md"
                onClick={handleSaveDraft}
                isLoading={isSavingDraft}
                loadingText="Saving Draft..."
                disabled={!title || isDispatching}
              >
                <Bookmark className="w-4 h-4 mr-1" />
                <span>{currentDraftId ? "Update Draft" : "Save Draft"}</span>
              </AppleButton>

              <AppleButton
                type="button"
                size="md"
                onClick={() => void handleOpenConfirmModal()}
                isLoading={isAutoVerifyingUrl}
                loadingText="Verifying URL..."
                disabled={
                  !videoFile ||
                  !title ||
                  selectedChannelIds.length === 0 ||
                  hasBlockingPreflightError ||
                  isDispatching ||
                  isGracePending
                }
                className="shadow-apple-soft"
              >
                <UploadCloud className="w-4 h-4 mr-1.5" />
                <span>Distribute Video</span>
              </AppleButton>
            </div>
          </section>
        </div>

        {/* Right Col: Channel Selector & Dispatch Action */}
        <div className="space-y-6">
          <AppleCard variant="canvas" className="p-4 sm:p-6 shadow-apple-soft">
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-[15px] font-semibold text-apple-ink">
                Target Channels
              </h4>
              <div className="flex items-center gap-2 text-xs text-apple-blue">
                <button
                  type="button"
                  onClick={selectAllChannels}
                  disabled={isDispatching}
                  className="px-1.5 py-1 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  All
                </button>
                <span>&bull;</span>
                <button
                  type="button"
                  onClick={deselectAllChannels}
                  disabled={isDispatching}
                  className="px-1.5 py-1 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  None
                </button>
              </div>
            </div>

            {/* Platform Filter Tabs */}
            <div className="flex items-center gap-1.5 mb-3 overflow-x-auto pb-1 text-xs">
              <button
                type="button"
                onClick={() => setPlatformFilter("all")}
                className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] border transition-colors tabular-nums cursor-pointer whitespace-nowrap shrink-0 ${platformFilter === "all"
                    ? "bg-neutral-900 border-neutral-900 text-white font-medium"
                    : "bg-neutral-50 border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
              >
                All ({channels.length})
              </button>
              <button
                type="button"
                onClick={() => setPlatformFilter("youtube")}
                className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] border transition-colors tabular-nums cursor-pointer whitespace-nowrap shrink-0 ${platformFilter === "youtube"
                    ? "bg-red-600 border-red-600 text-white font-medium"
                    : "bg-neutral-50 border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
              >
                YouTube ({channels.filter((c) => c.platform === "youtube").length})
              </button>
              <button
                type="button"
                onClick={() => setPlatformFilter("facebook")}
                className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] border transition-colors tabular-nums cursor-pointer whitespace-nowrap shrink-0 ${platformFilter === "facebook"
                    ? "bg-blue-600 border-blue-600 text-white font-medium"
                    : "bg-neutral-50 border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
              >
                Facebook ({channels.filter((c) => c.platform === "facebook").length})
              </button>
              <button
                type="button"
                onClick={() => setPlatformFilter("instagram")}
                className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] border transition-colors tabular-nums cursor-pointer whitespace-nowrap shrink-0 ${platformFilter === "instagram"
                    ? "bg-fuchsia-600 border-fuchsia-600 text-white font-medium"
                    : "bg-neutral-50 border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
              >
                Instagram ({channels.filter((c) => c.platform === "instagram").length})
              </button>
            </div>

            {filteredChannels.length > 0 ? (
              <div className="space-y-2">
                {filteredChannels.map((channel) => {
                  const isSelected = selectedChannelIds.includes(channel.id);
                  const isInactive = !channel.is_active;
                  const isYouTube = channel.platform === "youtube";
                  const isFacebook = channel.platform === "facebook";
                  const isInstagram = channel.platform === "instagram";

                  return (
                    <div
                      key={channel.id}
                      onClick={() => toggleChannel(channel.id)}
                      className={`p-2.5 rounded-[6px] border flex items-center justify-between transition-colors select-none ${isInactive
                          ? "border-amber-200 bg-amber-50/40 opacity-75 cursor-not-allowed"
                          : isSelected
                          ? "border-neutral-900 bg-neutral-50 cursor-pointer"
                          : "border-neutral-200 hover:bg-neutral-50/70 cursor-pointer"
                        } ${isDispatching ? "opacity-75 cursor-not-allowed" : ""}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChannelAvatar
                          src={channel.account_avatar_url}
                          alt={channel.account_name}
                          platform={channel.platform}
                          channelId={channel.id}
                          showPlatformBadge
                          className="w-8 h-8 rounded-[4px] border border-neutral-200"
                          iconClassName="w-4 h-4"
                        />
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-apple-ink truncate">
                            {channel.account_name}
                          </p>
                          <p className={`text-[11px] ${isInactive ? "text-amber-700 font-medium" : "text-apple-ink-muted"}`}>
                            {isInactive
                              ? "Disconnected • Reconnect in Channels"
                              : isYouTube
                              ? "YouTube Channel"
                              : isFacebook
                                ? "Facebook Page"
                                : "Instagram Reel"}
                          </p>
                        </div>
                      </div>

                      <div
                        className={`w-4 h-4 rounded-[2px] flex items-center justify-center shrink-0 transition-colors ${isSelected
                            ? "bg-neutral-900 text-white"
                            : "border border-neutral-300 bg-white"
                          }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-apple-parchment text-center text-xs text-apple-ink-muted space-y-3">
                <p>No YouTube channels connected yet.</p>
                <Link href="/channels">
                  <AppleButton size="sm">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Connect Channel</span>
                  </AppleButton>
                </Link>
              </div>
            )}
          </AppleCard>

          <YouTubePlaylistPicker
            selectedChannels={channels.filter((c) => selectedChannelIds.includes(c.id))}
            selectedPlaylists={youtubePlaylistByChannel}
            onChange={setYoutubePlaylistByChannel}
            disabled={isDispatching}
            variant="card"
          />

          {/* Upload Dispatch Action (Sidebar Summary) */}
          <AppleCard variant="canvas" className="p-6 shadow-apple-soft space-y-4">
            <h4 className="text-[15px] font-semibold text-apple-ink">
              Publishing Summary
            </h4>

            <div className="space-y-2 text-xs text-apple-ink-muted">
              <div className="flex justify-between">
                <span>Selected Channels:</span>
                <span className="font-semibold text-apple-ink">
                  {selectedChannelIds.length} channel{selectedChannelIds.length !== 1 ? "s" : ""}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Video:</span>
                <span className="font-semibold text-apple-ink">
                  {videoFile ? videoFile.name.slice(0, 20) + "..." : "None"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Tags:</span>
                <span className="font-semibold text-apple-ink">
                  {tags.length} tag{tags.length !== 1 ? "s" : ""}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Mode:</span>
                <span className="font-semibold text-apple-ink">
                  {isScheduled ? "Scheduled Release" : "Instant Upload"}
                </span>
              </div>
              {hasMetaSelected && isOver50Mb && (
                <div className="flex justify-between items-center gap-2">
                  <span>{metaLabel} (&gt;50 MB):</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      hostedVideoUrl ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {!hostedVideoUrl && (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    )}
                    {hostedVideoUrl ? "Hosted URL Ready" : "Hosted URL Needed"}
                  </span>
                </div>
              )}
            </div>

            {preflight && preflight.errors.length > 0 && (
              <div className="space-y-1.5">
                {preflight.errors.map((issue, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-[4px] bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-2"
                  >
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{issue.message}</span>
                  </div>
                ))}
              </div>
            )}

            {preflight && preflight.warnings.length > 0 && (
              <div className="space-y-1.5">
                {preflight.warnings.map((issue, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-[4px] bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{issue.message}</span>
                  </div>
                ))}
              </div>
            )}

            <AppleButton
              className="w-full shadow-apple-soft"
              size="lg"
              onClick={() => void handleOpenConfirmModal()}
              isLoading={isAutoVerifyingUrl}
              loadingText="Verifying URL..."
              disabled={
                !videoFile ||
                !title ||
                selectedChannelIds.length === 0 ||
                hasBlockingPreflightError ||
                isDispatching ||
                isGracePending
              }
            >
              <UploadCloud className="w-4 h-4 mr-1.5" />
              <span>
                {isDispatching
                  ? "Distributing..."
                  : isGracePending
                    ? "Starting soon..."
                    : `Distribute to ${selectedChannelIds.length} Channel${selectedChannelIds.length !== 1 ? "s" : ""
                    }`}
              </span>
            </AppleButton>
          </AppleCard>
        </div>
      </div>

      {/* Confirmation & Channel Selection Modal */}
      <DistributeConfirmModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleDistribute}
        isDispatching={isDispatching}
        videoFile={videoFile}
        videoMetadata={videoMetadata}
        thumbnailFile={thumbnailFile}
        title={title}
        description={description}
        tags={tags}
        categoryId={categoryId}
        privacyStatus={privacyStatus}
        isScheduled={isScheduled}
        scheduledDateTime={scheduledDateTime}
        verifiedHostedUrl={hostedVideoUrl || null}
        hostedUrlError={autoVerifyUrlError}
        channels={channels}
        selectedChannelIds={selectedChannelIds}
        onToggleChannel={toggleChannel}
        onSelectAll={selectAllChannels}
        onDeselectAll={deselectAllChannels}
      />

      {/* Real-time Progress Modal */}
      <UploadProgressModal
        isOpen={isProgressModalOpen}
        onClose={() => setIsProgressModalOpen(false)}
        onRetryFailed={handleRetryFailedChannels}
        onEditAndRetry={() => setIsProgressModalOpen(false)}
        isRetrying={isDispatching}
        videoTitle={title}
        progressMap={progressMap}
      />

      {/* AI Content Engine Copilot Modal */}
      <AIMetadataModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        initialTopic={title || (videoFile?.name ? videoFile.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ") : "")}
        durationSeconds={videoMetadata?.duration}
        onApply={(meta) => {
          setTitle(meta.title);
          setDescription(meta.description);
          setTags(meta.tags);
          setCategoryId(meta.categoryId);
          setDraftNotice("AI metadata applied to form successfully! (Title, Description, Tags, Category)");
          setTimeout(() => setDraftNotice(null), 4000);
        }}
      />
    </div>
  );
};
