"use client";

import React, { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";
import { PlatformIcon } from "@/components/ui/platform-icon";
import {
  getRequiredMinScheduleMinutes,
  PLATFORM_SCHEDULE_RULES,
} from "@/lib/utils/schedule-bounds";
import type { SocialPlatform } from "@/lib/validation/video-preflight";

interface ScheduleRulesPopoverProps {
  selectedPlatforms?: SocialPlatform[];
  align?: "left" | "right";
}

const ORDERED_PLATFORMS: SocialPlatform[] = ["youtube", "facebook", "instagram"];

export const ScheduleRulesPopover: React.FC<ScheduleRulesPopoverProps> = ({
  selectedPlatforms = [],
  align = "left",
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const minMinutes = getRequiredMinScheduleMinutes(selectedPlatforms);
  const hasFacebook = selectedPlatforms.includes("facebook");

  const openPopover = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => setOpen(false), 120);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center"
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onFocus={openPopover}
        aria-expanded={open}
        aria-label="View platform scheduling window rules"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-medium text-neutral-600 hover:text-neutral-900 transition-colors cursor-pointer"
      >
        <Info className="w-3 h-3 text-apple-blue shrink-0" />
        <span>
          Min +{minMinutes}m{hasFacebook ? " · Max 30d" : ""}
        </span>
      </button>

      {open && (
        <div
          role="tooltip"
          className={`absolute top-full mt-2 z-50 w-[min(320px,calc(100vw-2rem))] rounded-[8px] border border-neutral-200 bg-white shadow-[0_14px_36px_rgba(17,24,39,0.14)] p-3.5 text-left space-y-2.5 animate-in fade-in zoom-in-95 duration-100 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="space-y-0.5">
            <p className="text-[12px] font-semibold text-neutral-900">
              Platform Scheduling Windows
            </p>
            <p className="text-[11px] text-neutral-500">
              Past dates &amp; times are blocked. Currently required:{" "}
              <strong className="text-neutral-900">
                at least +{minMinutes} minutes ahead
                {hasFacebook ? " (max 30 days)" : ""}
              </strong>
              .
            </p>
          </div>

          <div className="space-y-2 border-t border-neutral-100 pt-2">
            {ORDERED_PLATFORMS.map((platform) => {
              const rule = PLATFORM_SCHEDULE_RULES[platform];
              const isSelected = selectedPlatforms.includes(platform);
              return (
                <div
                  key={platform}
                  className={`p-2 rounded-[6px] border text-[11px] space-y-0.5 ${
                    isSelected
                      ? "bg-blue-50/70 border-blue-200/80"
                      : "bg-neutral-50/80 border-neutral-200/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-900">
                      <PlatformIcon
                        platform={platform}
                        variant="brand"
                        className="w-3.5 h-3.5"
                      />
                      <span>{rule.label}</span>
                      {isSelected && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wide px-1 py-0.2 rounded bg-blue-600 text-white">
                          Active
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold text-neutral-700 shrink-0">
                      {rule.windowLabel}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-neutral-600 leading-snug">
                    {rule.summary}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
