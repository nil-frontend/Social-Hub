"use client";

import React, { useState } from "react";
import toast, { Toast } from "react-hot-toast";
import { CheckCircle2, Clock, Loader2, RotateCcw, Send, X } from "lucide-react";

export interface UndoActionResult {
  ok: boolean;
  undoneMessage?: string;
  warning?: string;
  error?: string;
}

interface ScheduledUndoCardProps {
  t: Toast;
  title: string;
  description?: string;
  onUndo: () => Promise<UndoActionResult>;
}

function ScheduledUndoCard({ t, title, description, onUndo }: ScheduledUndoCardProps) {
  const [isUndoing, setIsUndoing] = useState(false);

  const handleUndoClick = async () => {
    if (isUndoing) return;
    setIsUndoing(true);
    try {
      const result = await onUndo();
      toast.dismiss(t.id);
      if (result.ok) {
        if (result.warning) {
          toast.success(result.undoneMessage || "Schedule cancelled.", { duration: 4000 });
          toast(result.warning, { duration: 6500 });
        } else {
          toast.success(result.undoneMessage || "Schedule cancelled.", { duration: 3500 });
        }
      } else {
        toast.error(result.error || "Failed to undo schedule.");
      }
    } catch (err: any) {
      toast.dismiss(t.id);
      toast.error(err?.message || "Failed to undo schedule.");
    }
  };

  return (
    <div
      className={`pointer-events-auto w-[360px] max-w-[calc(100vw-2rem)] bg-white border border-[#e5e7eb] rounded-[6px] shadow-[0_8px_24px_rgba(17,24,39,0.08)] p-3.5 transition-opacity duration-150 ${
        t.visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="w-7 h-7 rounded-[4px] bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0 mt-0.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-[#111827] leading-snug">{title}</p>
          {description && (
            <p className="text-[12px] text-[#6b7280] mt-0.5 leading-snug">{description}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isUndoing}
            onClick={handleUndoClick}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[4px] text-[12px] font-semibold bg-[#111827] text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isUndoing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>{isUndoing ? "Undoing" : "Undo"}</span>
          </button>

          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => toast.dismiss(t.id)}
            className="p-1 rounded-[4px] text-[#9ca3af] hover:text-[#111827] hover:bg-[#f3f4f6] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Displays a 10-second bottom-right confirmation toast with a real server-backed Undo button
 * for scheduled single uploads and batch queue items.
 */
export function showScheduledUndoToast({
  title,
  description,
  durationMs = 10000,
  onUndo,
}: {
  title: string;
  description?: string;
  durationMs?: number;
  onUndo: () => Promise<UndoActionResult>;
}) {
  return toast.custom(
    (t) => (
      <ScheduledUndoCard t={t} title={title} description={description} onUndo={onUndo} />
    ),
    { duration: durationMs }
  );
}

/**
 * Shows an 8-second bottom-right grace-period countdown toast before immediate video publishing begins.
 * Returns a cancel function so callers can clean up the timer cleanly on unmount.
 */
export function showPublishGraceToast({
  channelCount,
  seconds = 8,
  onSendNow,
  onUndo,
}: {
  channelCount: number;
  seconds?: number;
  onSendNow: () => void;
  onUndo?: () => void;
}): () => void {
  const toastId = `publish-grace-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  let remaining = seconds;
  let settled = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const settle = (mode: "send" | "undo" | "abort") => {
    if (settled) return;
    settled = true;
    cleanup();
    toast.dismiss(toastId);

    if (mode === "send") {
      onSendNow();
    } else if (mode === "undo") {
      onUndo?.();
      toast("Publish cancelled before upload started.", { duration: 3000 });
    }
  };

  const render = (secLeft: number) => {
    const pct = Math.max(0, Math.min(100, (secLeft / seconds) * 100));
    toast.custom(
      (t) => (
        <div
          className={`pointer-events-auto w-[360px] max-w-[calc(100vw-2rem)] bg-white border border-[#e5e7eb] rounded-[6px] shadow-[0_8px_24px_rgba(17,24,39,0.08)] overflow-hidden transition-opacity duration-150 ${
            t.visible ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="p-3.5 flex items-start gap-3">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center shrink-0 mt-0.5">
              <Clock className="w-4 h-4 text-[#111827]" />
            </div>

            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-[#111827] leading-snug tabular-nums">
                Publishing to {channelCount} {channelCount === 1 ? "channel" : "channels"} in{" "}
                {secLeft}s…
              </p>
              <p className="text-[12px] text-[#6b7280] mt-0.5 leading-snug">
                Click Undo to cancel before upload starts.
              </p>

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => settle("undo")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-[12px] font-semibold bg-[#111827] text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={() => settle("send")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-[12px] font-medium text-[#374151] bg-white border border-[#e5e7eb] hover:bg-[#f9fafb] transition-colors cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>Send Now</span>
                </button>
              </div>
            </div>
          </div>

          <div className="h-[2px] w-full bg-[#f3f4f6]">
            <div
              className="h-full bg-[#111827] transition-[width] duration-1000 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      ),
      { id: toastId, duration: Infinity }
    );
  };

  render(remaining);

  timer = setInterval(() => {
    if (settled) {
      cleanup();
      return;
    }
    remaining -= 1;
    if (remaining <= 0) {
      settle("send");
    } else {
      render(remaining);
    }
  }, 1000);

  return () => {
    settle("abort");
  };
}
