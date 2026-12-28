"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { AppleButton } from "@/components/ui/apple/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { LocalTime } from "@/components/ui/local-time";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { rescheduleDropAction, cancelScheduledDropAction } from "@/app/actions/calendar";
import { retryScheduledTaskAction } from "@/app/actions/tasks";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import {
  getScheduleBounds,
  validateScheduleTimestamp,
} from "@/lib/utils/schedule-bounds";
import { ScheduleRulesPopover } from "@/components/upload/schedule-rules-popover";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import {
  buildErrorDiagnosticReport,
  buildFeedbackErrorUrl,
  getUploadErrorHint,
} from "@/lib/utils/error-hints";
import type { CalendarDrop } from "@/types/calendar";
import {
  X,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Trash2,
  RotateCcw,
  Copy,
  Check,
  Bug,
} from "lucide-react";

interface RescheduleModalProps {
  drop: CalendarDrop | null;
  isOpen: boolean;
  onClose: () => void;
  onRescheduled: (dropId: string, draftId: string, newDateTimeIso: string) => void;
  onCancelled: (dropId: string, draftId: string) => void;
  onRetried?: (dropId: string) => void;
}

export const RescheduleModal: React.FC<RescheduleModalProps> = ({
  drop,
  isOpen,
  onClose,
  onRescheduled,
  onCancelled,
  onRetried,
}) => {
  const [selectedDateTime, setSelectedDateTime] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"reschedule" | "cancel" | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize datetime input from drop's local time
  useEffect(() => {
    if (drop && drop.scheduledAt) {
      const d = new Date(drop.scheduledAt);
      if (!isNaN(d.getTime())) {
        // Format to YYYY-MM-DDTHH:mm for datetime-local input
        const pad = (n: number) => n.toString().padStart(2, "0");
        const formatted = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
          d.getDate()
        )}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        setSelectedDateTime(formatted);
      }
    }
  }, [drop]);

  if (!isOpen || !drop) return null;

  const validateAndRequestReschedule = () => {
    if (!selectedDateTime) return;
    setErrorMessage(null);

    const check = validateScheduleTimestamp(selectedDateTime, [drop.platform]);
    if (!check.valid) {
      setErrorMessage(check.error || "Please select a valid future release date and time.");
      return;
    }

    setConfirmAction("reschedule");
  };

  const handleSaveReschedule = async () => {
    if (!selectedDateTime) return;
    setIsUpdating(true);
    setErrorMessage(null);

    try {
      const isoString = new Date(selectedDateTime).toISOString();
      const res = await rescheduleDropAction(drop.draftId, isoString, drop.id);
      if (res.success) {
        if (res.warning) {
          toast(res.warning, { duration: 5000 });
        } else {
          toast.success("Scheduled drop updated.");
        }
        onRescheduled(drop.id, drop.draftId, isoString);
        onClose();
      } else {
        setErrorMessage(res.error || "Failed to update scheduled drop.");
        toast.error(res.error || "Failed to update scheduled drop.");
      }
    } catch (err) {
      const msg = formatClientActionError(err, "Failed to update scheduled drop.");
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsUpdating(false);
      setConfirmAction(null);
    }
  };

  const handleCancelDrop = async () => {
    setIsCancelling(true);
    setErrorMessage(null);

    try {
      const res = await cancelScheduledDropAction(drop.draftId, drop.id);
      if (res.success) {
        if (res.warning) {
          toast(res.warning, { duration: 5000 });
        } else {
          toast.success("Scheduled drop cancelled.");
        }
        onCancelled(drop.id, drop.draftId);
        onClose();
      } else {
        setErrorMessage(res.error || "Failed to cancel scheduled drop.");
        toast.error(res.error || "Failed to cancel scheduled drop.");
      }
    } catch (err) {
      const msg = formatClientActionError(err, "Failed to cancel scheduled drop.");
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsCancelling(false);
      setConfirmAction(null);
    }
  };

  const handleRetryFailedDrop = async () => {
    setIsRetrying(true);
    setErrorMessage(null);
    try {
      const res = await retryScheduledTaskAction(drop.id);
      if (res.success) {
        toast.success("Task re-queued. It will run on the next worker cycle.");
        onRetried?.(drop.id);
        onClose();
      } else {
        setErrorMessage(res.error || "Could not re-queue this drop.");
        toast.error(res.error || "Could not re-queue this drop.");
      }
    } catch (err) {
      const msg = formatClientActionError(err, "Could not re-queue this drop.");
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsRetrying(false);
    }
  };

  const handleCopyDiagnostic = async () => {
    const report = buildErrorDiagnosticReport({
      platform: drop.platform,
      channelName: drop.channelName,
      videoTitle: drop.title,
      error: drop.errorMessage || "Unknown scheduled drop error",
      errorCode: drop.errorCode,
      errorStage: drop.errorStage,
    });
    try {
      await navigator.clipboard.writeText(report);
      setCopiedError(true);
      toast.success("Diagnostic report copied.");
      setTimeout(() => setCopiedError(false), 2000);
    } catch {
      toast.error("Could not copy error diagnostic.");
    }
  };

  const platformInfo = {
    youtube: {
      name: "YouTube",
      icon: <PlatformIcon platform="youtube" variant="brand" className="w-4 h-4" />,
      badge: "bg-red-50 text-red-700 border-red-200",
    },
    facebook: {
      name: "Facebook Page",
      icon: <PlatformIcon platform="facebook" variant="brand" className="w-4 h-4" />,
      badge: "bg-blue-50 text-blue-700 border-blue-200",
    },
    instagram: {
      name: "Instagram Reel",
      icon: <PlatformIcon platform="instagram" variant="brand" className="w-4 h-4" />,
      badge: "bg-pink-50 text-pink-700 border-pink-200",
    },
  }[drop.platform];

  const userTimezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const { minAttr, maxAttr, hasFacebookLimit } = getScheduleBounds([drop.platform]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-neutral-950/45 transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product z-10 overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-neutral-100 flex items-center justify-center border border-neutral-200">
              <Calendar className="w-4 h-4 text-neutral-700" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-neutral-900">
                Scheduled Drop Details
              </h3>
              <p className="text-[11px] text-neutral-500">
                Inspect release status or reschedule across synced platforms.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Video Metadata Card */}
          <div className="p-3.5 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <h4 className="text-[14px] font-semibold text-apple-ink leading-snug">
                {drop.title}
              </h4>
              <span
                className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 flex items-center gap-1 ${platformInfo.badge}`}
              >
                {platformInfo.icon}
                <span>{platformInfo.name}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-apple-ink-muted">
              <ChannelAvatar
                src={drop.channelAvatarUrl}
                alt={drop.channelName}
                platform={drop.platform}
                channelId={drop.channelId}
                className="w-[18px] h-[18px] rounded-full"
                iconClassName="w-3 h-3"
              />
              <span>{drop.channelName}</span>
              <span>•</span>
              <span
                className={`inline-flex items-center gap-1 font-medium capitalize ${
                  drop.status === "published"
                    ? "text-emerald-700"
                    : drop.status === "failed"
                    ? "text-rose-600"
                    : "text-amber-700"
                }`}
              >
                {drop.status === "published" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : drop.status === "failed" ? (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>{drop.status}</span>
              </span>
            </div>

            {drop.createdAt && (
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 tabular-nums">
                <span>Created:</span>
                <LocalTime
                  date={drop.createdAt}
                  format="full"
                  className="font-medium text-neutral-700"
                />
              </div>
            )}

            {sanitizeSafeHttpUrl(drop.platformVideoUrl) && (
              <a
                href={sanitizeSafeHttpUrl(drop.platformVideoUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-apple-blue font-medium hover:underline pt-1"
              >
                <span>
                  {drop.status === "scheduled" ? "Preview Scheduled Video" : "View Live Video"}
                </span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* Failed Drop Diagnostics & Recovery */}
          {drop.status === "failed" && (
            <div className="p-3.5 rounded-[6px] border border-rose-200 bg-rose-50/85 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-800">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                    <span>Failure Diagnostics</span>
                  </span>
                  {drop.errorCode && (
                    <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-rose-700">
                      {drop.errorCode}
                    </span>
                  )}
                  {drop.errorStage && (
                    <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-neutral-600">
                      {drop.errorStage}
                    </span>
                  )}
                  {(drop.retryCount ?? 0) > 0 && (
                    <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-white border border-rose-200 text-neutral-600">
                      Attempts: {drop.retryCount}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyDiagnostic()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-white border border-rose-200 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  {copiedError ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Diagnostic</span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-xs text-rose-800 font-medium break-words whitespace-pre-wrap">
                {drop.errorMessage || "Scheduled publish failed before a specific error code was returned."}
              </p>

              {getUploadErrorHint(drop.platform, drop.errorMessage) && (
                <p className="text-[11px] text-rose-700/90 leading-relaxed">
                  {getUploadErrorHint(drop.platform, drop.errorMessage)}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {drop.canRetry && (
                  <AppleButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleRetryFailedDrop()}
                    isLoading={isRetrying}
                    loadingText="Re-queuing..."
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Now</span>
                  </AppleButton>
                )}

                <Link
                  href={buildFeedbackErrorUrl({
                    taskId: drop.id,
                    platform: drop.platform,
                    channelName: drop.channelName,
                    videoTitle: drop.title,
                    errorCode: drop.errorCode,
                    errorStage: drop.errorStage,
                    errorMessage: drop.errorMessage,
                    route: "/calendar",
                  })}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] border border-rose-300 bg-white text-[12px] font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                >
                  <Bug className="w-3.5 h-3.5" />
                  <span>Report Error</span>
                </Link>
              </div>
            </div>
          )}

          {/* Rescheduling Form */}
          {drop.status === "scheduled" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-apple-ink-muted" />
                    <span>Release Date & Time</span>
                  </label>
                  <ScheduleRulesPopover selectedPlatforms={[drop.platform]} />
                </div>
                <span className="text-[11px] text-apple-ink-muted font-mono">
                  {userTimezone}
                </span>
              </div>

              <input
                type="datetime-local"
                min={minAttr}
                max={maxAttr}
                value={selectedDateTime}
                onChange={(e) => {
                  setSelectedDateTime(e.target.value);
                  setErrorMessage(null);
                }}
                onBlur={() => {
                  if (!selectedDateTime) return;
                  const check = validateScheduleTimestamp(selectedDateTime, [drop.platform]);
                  if (!check.valid) {
                    setSelectedDateTime(check.earliestValidLocalInput);
                    setErrorMessage(null);
                    toast("Adjusted past/too-soon time to earliest valid slot.");
                  }
                }}
                className="w-full bg-white text-neutral-900 text-[13.5px] border border-neutral-200 rounded-[4px] px-3 py-2 outline-none focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10 transition-colors cursor-pointer font-medium tabular-nums"
              />

              {hasFacebookLimit && (
                <p className="text-[11px] text-neutral-500 tabular-nums">
                  Facebook Pages restrict native schedules between 10 minutes and 30 days ahead.
                </p>
              )}

              {/* Quick Offset Presets */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-apple-ink-muted">Quick Presets:</span>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    now.setHours(now.getHours() + 2);
                    const pad = (n: number) => n.toString().padStart(2, "0");
                    setSelectedDateTime(
                      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
                        now.getDate()
                      )}T${pad(now.getHours())}:${pad(now.getMinutes())}`
                    );
                  }}
                  className="px-2.5 py-1 sm:py-0.5 text-[11px] rounded-md bg-apple-parchment hover:bg-apple-hairline text-apple-ink border border-apple-hairline transition-colors cursor-pointer"
                >
                  +2 Hours
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(selectedDateTime || Date.now());
                    d.setDate(d.getDate() + 1);
                    const pad = (n: number) => n.toString().padStart(2, "0");
                    setSelectedDateTime(
                      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
                        d.getDate()
                      )}T${pad(d.getHours())}:${pad(d.getMinutes())}`
                    );
                  }}
                  className="px-2.5 py-1 sm:py-0.5 text-[11px] rounded-md bg-apple-parchment hover:bg-apple-hairline text-apple-ink border border-apple-hairline transition-colors cursor-pointer"
                >
                  +1 Day
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(selectedDateTime || Date.now());
                    d.setDate(d.getDate() + 7);
                    const pad = (n: number) => n.toString().padStart(2, "0");
                    setSelectedDateTime(
                      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
                        d.getDate()
                      )}T${pad(d.getHours())}:${pad(d.getMinutes())}`
                    );
                  }}
                  className="px-2.5 py-1 sm:py-0.5 text-[11px] rounded-md bg-apple-parchment hover:bg-apple-hairline text-apple-ink border border-apple-hairline transition-colors cursor-pointer"
                >
                  +1 Week
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-apple-hairline bg-apple-canvas/90 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2 shrink-0">
          {drop.status === "scheduled" ? (
            <button
              type="button"
              onClick={() => setConfirmAction("cancel")}
              disabled={isCancelling || isUpdating}
              className="text-xs text-rose-600 hover:text-rose-700 flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isCancelling ? "Cancelling..." : "Cancel Drop"}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5">
            <AppleButton variant="ghost" size="sm" onClick={onClose}>
              Close
            </AppleButton>
            {drop.status === "scheduled" && (
              <AppleButton
                variant="primary"
                size="sm"
                onClick={validateAndRequestReschedule}
                isLoading={isUpdating}
                loadingText="Saving..."
                disabled={isCancelling}
              >
                Save New Time
              </AppleButton>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmAction === "reschedule"}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleSaveReschedule}
        isLoading={isUpdating}
        title="Confirm Reschedule"
        description={`Update the release schedule for this ${platformInfo.name} channel and your calendar?`}
        confirmLabel="Confirm New Time"
        details={[
          { label: "Video", value: drop.title },
          { label: "Platform", value: platformInfo.name },
          {
            label: "New Time",
            value: selectedDateTime
              ? new Date(selectedDateTime).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "-",
          },
        ]}
      />

      <ConfirmModal
        isOpen={confirmAction === "cancel"}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleCancelDrop}
        isLoading={isCancelling}
        variant="danger"
        title="Cancel Scheduled Drop?"
        description={`This will unschedule this ${platformInfo.name} drop (${drop.channelName}) without affecting your other channels.`}
        confirmLabel="Confirm Cancel Drop"
        details={[
          { label: "Video", value: drop.title },
          { label: "Channel", value: drop.channelName },
        ]}
      />
    </div>
  );
};
