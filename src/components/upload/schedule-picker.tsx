"use client";

import React from "react";
import { Calendar, Clock, AlertTriangle } from "lucide-react";
import type { SocialPlatform } from "@/lib/validation/video-preflight";
import { formatLocalDateTimeInput, getScheduleBounds } from "@/lib/utils/schedule-bounds";

interface SchedulePickerProps {
  value: string; // ISO or datetime-local string
  onChange: (isoString: string) => void;
  disabled?: boolean;
  selectedPlatforms?: SocialPlatform[];
}

export const SchedulePicker: React.FC<SchedulePickerProps> = ({
  value,
  onChange,
  disabled = false,
  selectedPlatforms = [],
}) => {
  const { minAttr, maxAttr, hasFacebookLimit } = getScheduleBounds(selectedPlatforms);

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const localVal = e.target.value;
    if (!localVal) {
      onChange("");
      return;
    }
    const dateObj = new Date(localVal);
    onChange(dateObj.toISOString());
  };

  // Convert current ISO string to datetime-local format for the input
  const getInputValue = (): string => {
    if (!value) return "";
    try {
      const dateObj = new Date(value);
      if (isNaN(dateObj.getTime())) return "";
      return formatLocalDateTimeInput(dateObj);
    } catch {
      return "";
    }
  };

  // Format readable display date
  const getFormattedDate = (): string => {
    if (!value) return "";
    try {
      const dateObj = new Date(value);
      if (isNaN(dateObj.getTime())) return "";
      return dateObj.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return "";
    }
  };

  const timeZoneName =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "Local Time";

  const hasInstagram = selectedPlatforms.includes("instagram");
  const hasFacebook = selectedPlatforms.includes("facebook");

  let fbWindowError: string | null = null;
  if (hasFacebook && value) {
    const targetMs = new Date(value).getTime();
    if (!isNaN(targetMs)) {
      const diffMs = targetMs - Date.now();
      if (diffMs < 10 * 60 * 1000) {
        fbWindowError = "Facebook requires scheduled videos to be at least 10 minutes ahead.";
      } else if (diffMs > 30 * 24 * 60 * 60 * 1000) {
        fbWindowError = "Facebook native scheduling only supports up to 30 days ahead.";
      }
    }
  }

  return (
    <div className="p-4 rounded-[6px] bg-apple-pearl border border-apple-hairline space-y-3">
      <div className="flex items-center justify-between text-xs text-apple-ink-muted">
        <span className="flex items-center gap-1.5 font-medium text-apple-ink">
          <Clock className="w-3.5 h-3.5 text-apple-blue" />
          <span>Release Schedule</span>
        </span>
        <span suppressHydrationWarning className="text-[11px] tabular-nums">{timeZoneName}</span>
      </div>

      <input
        type="datetime-local"
        min={minAttr}
        max={maxAttr}
        value={getInputValue()}
        onChange={handleDateChange}
        disabled={disabled}
        className="w-full bg-apple-canvas text-apple-ink text-[14px] border border-apple-hairline rounded-[4px] px-3.5 py-2 outline-none focus:border-apple-blue-focus focus:ring-2 focus:ring-apple-blue/20 transition-all cursor-pointer tabular-nums"
      />

      {hasFacebookLimit && (
        <div className="text-[11px] text-neutral-500 flex items-center justify-between tabular-nums">
          <span>Facebook scheduling window enforced:</span>
          <span className="font-medium text-neutral-700">+11 min to 30 days ahead</span>
        </div>
      )}

      {value && (
        <div className="text-xs text-apple-blue flex items-center gap-1.5 font-medium">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span suppressHydrationWarning>Will publish on {getFormattedDate()}</span>
        </div>
      )}

      {hasInstagram && (
        <div className="p-2.5 rounded-[4px] bg-blue-50 border border-blue-200 text-[11px] text-blue-900 flex items-start gap-2">
          <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
          <span>
            <strong>Instagram Queue Enabled:</strong> Your Reel will be securely staged in storage and auto-published at the scheduled release time.
          </span>
        </div>
      )}

      {fbWindowError && (
        <div className="p-2.5 rounded-[4px] bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>{fbWindowError}</span>
        </div>
      )}

      <p className="text-[11px] text-apple-ink-muted leading-relaxed">
        YouTube holds scheduled videos private until release. Facebook Pages accept native schedules between 10 minutes and 30 days ahead.
      </p>
    </div>
  );
};
