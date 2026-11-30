"use client";

import React, { useTransition } from "react";
import Image from "next/image";
import toast from "react-hot-toast";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { disconnectChannel, toggleChannelActive } from "@/app/actions/channels";
import type { SocialAccount } from "@/types/database";
import { Tv, Users, Trash2, Power, ExternalLink, Instagram, Share2 } from "lucide-react";

interface ChannelCardProps {
  channel: SocialAccount;
}

export const ChannelCard: React.FC<ChannelCardProps> = ({ channel }) => {
  const [isPending, startTransition] = useTransition();

  const isYouTube = channel.platform === "youtube";
  const isFacebook = channel.platform === "facebook";
  const isInstagram = channel.platform === "instagram";

  const subscriberCount = channel.platform_metadata?.subscriber_count
    ? parseInt(channel.platform_metadata.subscriber_count as string, 10).toLocaleString()
    : null;

  const category = channel.platform_metadata?.category as string | undefined;
  const customUrl = channel.platform_metadata?.custom_url as string | undefined;
  const username = channel.platform_metadata?.username as string | undefined;

  const handleDisconnect = () => {
    if (confirm(`Are you sure you want to disconnect "${channel.account_name}"?`)) {
      startTransition(async () => {
        try {
          await disconnectChannel(channel.id);
          toast.success(`Disconnected ${channel.account_name}`);
        } catch (err: any) {
          toast.error(err?.message || "Failed to disconnect channel");
        }
      });
    }
  };

  const handleToggle = () => {
    startTransition(async () => {
      const nextState = !channel.is_active;
      try {
        await toggleChannelActive(channel.id, nextState);
        toast.success(
          nextState
            ? `${channel.account_name} activated`
            : `${channel.account_name} paused`
        );
      } catch (err: any) {
        toast.error(err?.message || "Failed to update channel state");
      }
    });
  };

  // Determine platform visuals
  const platformBadge = isYouTube ? (
    <AppleBadge variant="youtube" size="sm">
      YouTube
    </AppleBadge>
  ) : isFacebook ? (
    <AppleBadge variant="facebook" size="sm">
      Facebook Page
    </AppleBadge>
  ) : (
    <AppleBadge variant="instagram" size="sm">
      Instagram Reel
    </AppleBadge>
  );

  const fallbackBg = isYouTube
    ? "bg-red-50 text-red-600"
    : isFacebook
    ? "bg-blue-50 text-blue-600"
    : "bg-pink-50 text-pink-600";

  return (
    <AppleCard
      variant="canvas"
      className={`p-5 transition-colors duration-150 ${
        !channel.is_active ? "opacity-70 bg-neutral-50" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        {/* Left: Avatar + Details */}
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`relative w-12 h-12 rounded-[6px] overflow-hidden ${fallbackBg} border border-neutral-200 shrink-0 flex items-center justify-center`}
          >
            {channel.account_avatar_url ? (
              <Image
                src={channel.account_avatar_url}
                alt={channel.account_name}
                width={56}
                height={56}
                className="object-cover w-full h-full"
                unoptimized
              />
            ) : isYouTube ? (
              <Tv className="w-6 h-6" />
            ) : isFacebook ? (
              <Share2 className="w-6 h-6" />
            ) : (
              <Instagram className="w-6 h-6" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[17px] font-semibold text-apple-ink truncate">
                {channel.account_name}
              </h3>
              {platformBadge}
            </div>

            {/* Platform Sub-links */}
            {isYouTube && customUrl && (
              <a
                href={`https://youtube.com/${customUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-apple-ink-muted hover:text-apple-blue flex items-center gap-1 mt-0.5"
              >
                <span>{customUrl}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {isInstagram && username && (
              <a
                href={`https://instagram.com/${username}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-apple-ink-muted hover:text-apple-blue flex items-center gap-1 mt-0.5"
              >
                <span>@{username}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {isFacebook && category && (
              <p className="text-[13px] text-apple-ink-muted mt-0.5">
                {category}
              </p>
            )}

            <div className="flex items-center gap-4 text-xs text-apple-ink-muted mt-3">
              {subscriberCount && (
                <>
                  <span className="flex items-center gap-1.5 font-medium text-apple-ink">
                    <Users className="w-3.5 h-3.5 text-apple-ink-muted" />
                    <span>{subscriberCount} subscribers</span>
                  </span>
                  <span>&bull;</span>
                </>
              )}
              <span suppressHydrationWarning>
                Connected{" "}
                {new Date(channel.connected_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggle}
            disabled={isPending}
            className={`p-2 rounded-[4px] border transition-colors cursor-pointer ${
              channel.is_active
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                : "border-neutral-200 bg-neutral-50 text-neutral-500 hover:text-neutral-900"
            }`}
            title={channel.is_active ? "Channel is Active (Click to Pause)" : "Channel is Paused (Click to Activate)"}
          >
            <Power className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            disabled={isPending}
            className="p-2 rounded-[4px] border border-neutral-200 hover:border-rose-200 hover:bg-rose-50 text-neutral-500 hover:text-rose-600 transition-colors cursor-pointer"
            title="Disconnect Channel"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </AppleCard>
  );
};
