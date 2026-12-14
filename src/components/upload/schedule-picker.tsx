"use client";

import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Calendar, Clock, AlertTriangle } from "lucide-react";
import type { SocialPlatform } from "@/lib/validation/video-preflight";
import {
  formatLocalDateTimeInput,
  getScheduleBounds,
  validateScheduleTimestamp,
} from "@/lib/utils/schedule-bounds";
import { ScheduleRulesPopover } from "@/components/upload/schedule-rules-popover";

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
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const bounds = getScheduleBounds(selectedPlatforms, nowMs);
  const validation = value
    ? validateScheduleTimestamp(value, selectedPlatforms, nowMs)
    : null;

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const localVal = e.target.value;
    if (!localVal) {
      onChange("");
      return;
    }
    const dateObj = new Date(localVal);
    if (!Number.isNaN(dateObj.getTime())) {
      onChange(dateObj.toISOString());
    }
  };

  const handleSnapToValid = (silent = false) => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    const check = validateScheduleTimestamp(value, selectedPlatforms, freshNow);
    if (!value || check.valid) return;

    if (check.isTooFar && bounds.maxDate) {
      onChange(bounds.maxDate.toISOString());
      if (!silent) {
        toast("Adjusted to 30-day Facebook maximum limit.");
      }
      return;
    }

    onChange(check.earliestValidIso);
    if (!silent) {
      toast("Past or too-soon time adjusted to earliest valid release slot.");
    }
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
  const hasValidationError = Boolean(validation && !validation.valid);

  return (
    <div className="p-4 rounded-[6px] bg-apple-pearl border border-apple-hairline space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-apple-ink-muted">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 font-medium text-apple-ink">
            <Clock className="w-3.5 h-3.5 text-apple-blue" />
            <span>Release Schedule</span>
          </span>
          <ScheduleRulesPopover selectedPlatforms={selectedPlatforms} />
        </div>
        <span suppressHydrationWarning className="text-[11px] tabular-nums">
          {timeZoneName}
        </span>
      </div>

      <input
        type="datetime-local"
        min={bounds.minAttr}
        max={bounds.maxAttr}
        value={getInputValue()}
        onChange={handleDateChange}
        onBlur={() => handleSnapToValid(false)}
        disabled={disabled}
        className={`w-full bg-apple-canvas text-apple-ink text-[14px] border rounded-[4px] px-3.5 py-2 outline-none focus:ring-2 transition-all cursor-pointer tabular-nums ${
          hasValidationError
            ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
            : "border-apple-hairline focus:border-apple-blue-focus focus:ring-apple-blue/20"
        }`}
      />

      {value && !hasValidationError && (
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

      {hasValidationError && validation?.error && (
        <div className="p-2.5 rounded-[4px] bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
            <span>{validation.error}</span>
          </div>
          <button
            type="button"
            onClick={() => handleSnapToValid(true)}
            className="px-2 py-0.5 rounded-[4px] bg-white border border-rose-300 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            Set Earliest Valid
          </button>
        </div>
      )}

      <p className="text-[11px] text-apple-ink-muted leading-relaxed">
        Minimum lead time: YouTube +{bounds.hasYouTubeLimit ? "15 min" : "—"}, Facebook{" "}
        {bounds.hasFacebookLimit ? "10 min–30 days" : "10 min–30 days"}, Instagram ≥5 min.
      </p>
    </div>
  );
};
