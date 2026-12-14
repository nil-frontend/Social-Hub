"use client";

import React, { useEffect, useState } from "react";
import { LocalTime } from "@/components/ui/local-time";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { PlatformIcon } from "@/components/ui/platform-icon";
import type { CalendarDrop } from "@/types/calendar";
import { Clock, CheckCircle2, AlertCircle } from "lucide-react";

interface DropCardProps {
  drop: CalendarDrop;
  onClick: (drop: CalendarDrop) => void;
}

const PLATFORM_CONFIG = {
  youtube: {
    name: "YouTube",
    short: "YT",
    accentBorder: "border-l-[#FF0000]",
  },
  facebook: {
    name: "Facebook",
    short: "FB",
    accentBorder: "border-l-[#1877F2]",
  },
  instagram: {
    name: "Instagram",
    short: "IG",
    accentBorder: "border-l-[#DD2A7B]",
  },
} as const;

export const DropCard: React.FC<DropCardProps> = ({ drop, onClick }) => {
  const [localTimeTitle, setLocalTimeTitle] = useState<string>("");

  useEffect(() => {
    const dropDate = new Date(drop.scheduledAt);
    if (isNaN(dropDate.getTime())) {
      setLocalTimeTitle("");
      return;
    }
    setLocalTimeTitle(
      dropDate.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    );
  }, [drop.scheduledAt]);

  const platformMeta = PLATFORM_CONFIG[drop.platform] || PLATFORM_CONFIG.youtube;
  const isFailed = drop.status === "failed";
  const isPublished = drop.status === "published";

  const surfaceClasses = isFailed
    ? "bg-rose-50/80 hover:bg-rose-50 border-rose-300 border-l-[3px] border-l-rose-600"
    : `bg-white hover:bg-neutral-50/90 border-neutral-200/90 hover:border-neutral-300 border-l-[3px] ${platformMeta.accentBorder}`;

  const statusLabel = isFailed ? "Failed" : isPublished ? "Live" : "Scheduled";

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClick(drop);
      }}
      className={`group relative p-2.5 rounded-[8px] border transition-all text-left cursor-pointer shadow-2xs active:scale-[0.98] space-y-1.5 ${surfaceClasses}`}
      title={`${platformMeta.name} • ${drop.channelName} • ${statusLabel}${
        localTimeTitle ? ` (${localTimeTitle})` : ""
      }\n${drop.title}`}
    >
      {/* Row 1: Platform Brand Icon + Release Time + Non-Clipping Status Pill */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <PlatformIcon
            platform={drop.platform}
            variant="badge"
            badgeClassName="w-[18px] h-[18px]"
            iconClassName="w-3 h-3"
          />
          <LocalTime
            date={drop.scheduledAt}
            format="time"
            className="text-[11px] font-semibold text-neutral-900 tracking-tight truncate tabular-nums"
          />
        </div>

        {isPublished ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-emerald-50 border border-emerald-200/80 text-[9.5px] font-bold uppercase tracking-wide text-emerald-700 leading-none shrink-0">
            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
            <span>Live</span>
          </span>
        ) : isFailed ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-rose-100 border border-rose-200 text-[9.5px] font-bold uppercase tracking-wide text-rose-800 leading-none shrink-0">
            <AlertCircle className="w-2.5 h-2.5 shrink-0" />
            <span>Failed</span>
          </span>
        ) : (
          <span
            title="Scheduled Release"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-amber-50 border border-amber-200/80 text-[9.5px] font-semibold uppercase tracking-wide text-amber-800 leading-none shrink-0"
          >
            <Clock className="w-2.5 h-2.5 shrink-0" />
            <span className="hidden xl:inline">Sched</span>
          </span>
        )}
      </div>

      {/* Row 2: Clean 2-line Video Title with Indic/Diacritic Breathing Room */}
      <p className="text-[12px] font-semibold text-neutral-900 leading-[1.38] line-clamp-2 break-words py-0.5">
        {drop.title}
      </p>

      {/* Row 3: Channel Avatar + Channel Handle/Name + Platform Short Code */}
      <div className="pt-1 border-t border-neutral-100 flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <ChannelAvatar
            src={drop.channelAvatarUrl}
            alt={drop.channelName}
            platform={drop.platform}
            channelId={drop.channelId}
            className="w-4 h-4 rounded-full border border-neutral-200"
            iconClassName="w-2.5 h-2.5"
            fallbackClassName="bg-neutral-100"
          />
          <span className="text-[10.5px] font-medium text-neutral-600 truncate">
            {drop.channelName}
          </span>
        </div>

        <span className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-400 shrink-0">
          {platformMeta.short}
        </span>
      </div>
    </div>
  );
};
