"use client";

import React, { useEffect, useState } from "react";
import { LocalTime } from "@/components/ui/local-time";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import type { CalendarDrop } from "@/types/calendar";
import { Tv, Share2, Instagram, Clock, CheckCircle2, AlertCircle } from "lucide-react";

interface DropCardProps {
  drop: CalendarDrop;
  onClick: (drop: CalendarDrop) => void;
}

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

  const platformStyles = {
    youtube: {
      bg: "bg-red-50 hover:bg-red-100/80 border-red-200/70 text-red-900",
      icon: <Tv className="w-3 h-3 text-red-600 shrink-0" />,
      dot: "bg-red-500",
    },
    facebook: {
      bg: "bg-blue-50 hover:bg-blue-100/80 border-blue-200/70 text-blue-900",
      icon: <Share2 className="w-3 h-3 text-blue-600 shrink-0" />,
      dot: "bg-blue-500",
    },
    instagram: {
      bg: "bg-pink-50 hover:bg-pink-100/80 border-pink-200/70 text-pink-900",
      icon: <Instagram className="w-3 h-3 text-pink-600 shrink-0" />,
      dot: "bg-pink-500",
    },
  }[drop.platform] || {
    bg: "bg-apple-parchment hover:bg-apple-hairline border-apple-hairline text-apple-ink",
    icon: <Clock className="w-3 h-3 text-apple-ink-muted shrink-0" />,
    dot: "bg-apple-ink-muted",
  };

  return (
    <div
      onClick={() => onClick(drop)}
      className={`group relative p-2 rounded-xl border transition-all text-left cursor-pointer shadow-2xs active:scale-[0.98] ${platformStyles.bg}`}
      title={
        localTimeTitle
          ? `${drop.title} (${localTimeTitle} on ${drop.channelName})`
          : `${drop.title} on ${drop.channelName}`
      }
    >
      <div className="flex items-center justify-between gap-1.5 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <ChannelAvatar
            src={drop.channelAvatarUrl}
            alt={drop.channelName}
            platform={drop.platform}
            channelId={drop.channelId}
            className="w-3.5 h-3.5 rounded-full"
            iconClassName="w-3 h-3"
            fallbackClassName="bg-transparent"
          />
          <LocalTime
            date={drop.scheduledAt}
            format="time"
            className="text-[10px] font-semibold tracking-tight truncate tabular-nums"
          />
        </div>

        {drop.status === "published" ? (
          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
        ) : drop.status === "failed" ? (
          <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
        ) : (
          <Clock className="w-3 h-3 text-amber-600 shrink-0" />
        )}
      </div>

      <p className="text-[11.5px] font-medium leading-tight line-clamp-2">
        {drop.title}
      </p>

      <div className="mt-1 flex items-center justify-between text-[10px] opacity-75">
        <span className="truncate max-w-[120px]">{drop.channelName}</span>
        {drop.status === "published" ? (
          <span className="text-[9px] uppercase font-bold text-emerald-700">Live</span>
        ) : drop.status === "failed" ? (
          <span className="text-[9px] uppercase font-bold text-rose-700">Failed</span>
        ) : null}
      </div>
    </div>
  );
};
