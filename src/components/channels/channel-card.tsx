"use client";

import React, { useState, useTransition } from "react";
import toast from "react-hot-toast";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { disconnectChannel, toggleChannelActive } from "@/app/actions/channels";
import type { SocialAccount } from "@/types/database";
import { Users, Trash2, Power, ExternalLink } from "lucide-react";
import { parseInstagramHandleInput } from "@/lib/meta/instagram-handle";

function buildSafeYouTubeChannelUrl(rawCustomUrl?: string): string | null {
  if (!rawCustomUrl) return null;
  const trimmed = rawCustomUrl.trim().replace(/^\/+/, "");
  if (!trimmed || !/^[@a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)?$/.test(trimmed)) {
    return null;
  }
  try {
    const url = new URL(`https://www.youtube.com/${trimmed}`);
    if (url.origin !== "https://www.youtube.com") return null;
    return url.toString();
  } catch {
    return null;
  }
}

interface ChannelCardProps {
  channel: SocialAccount;
}

export const ChannelCard: React.FC<ChannelCardProps> = ({ channel }) => {
  const [isPending, startTransition] = useTransition();
  const [isDisconnectOpen, setIsDisconnectOpen] = useState(false);

  const isYouTube = channel.platform === "youtube";
  const isFacebook = channel.platform === "facebook";
  const isInstagram = channel.platform === "instagram";

  const subscriberCount = channel.platform_metadata?.subscriber_count
    ? parseInt(channel.platform_metadata.subscriber_count as string, 10).toLocaleString()
    : null;

  const category = channel.platform_metadata?.category as string | undefined;
  const customUrl = channel.platform_metadata?.custom_url as string | undefined;
  const username = channel.platform_metadata?.username as string | undefined;
  const safeYouTubeUrl = isYouTube ? buildSafeYouTubeChannelUrl(customUrl) : null;
  const parsedIg = isInstagram && username ? parseInstagramHandleInput(username) : null;
  const safeInstagramUrl = parsedIg?.ok ? parsedIg.profileUrl : null;
  const safeInstagramHandle = parsedIg?.ok ? parsedIg.username : null;

  const handleConfirmDisconnect = () => {
    startTransition(async () => {
      try {
        await disconnectChannel(channel.id);
        toast.success(`Disconnected ${channel.account_name}`);
      } catch (err: any) {
        toast.error(err?.message || "Failed to disconnect channel");
      } finally {
        setIsDisconnectOpen(false);
      }
    });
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
          <ChannelAvatar
            src={channel.account_avatar_url}
            alt={channel.account_name}
            platform={channel.platform}
            channelId={channel.id}
            showPlatformBadge
            className="w-12 h-12 rounded-[6px] border border-neutral-200"
            iconClassName="w-6 h-6"
          />

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[17px] font-semibold text-apple-ink truncate">
                {channel.account_name}
              </h3>
              {platformBadge}
            </div>

            {/* Platform Sub-links */}
            {safeYouTubeUrl && customUrl && (
              <a
                href={safeYouTubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-apple-ink-muted hover:text-apple-blue flex items-center gap-1 mt-0.5"
              >
                <span>{customUrl}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {safeInstagramUrl && safeInstagramHandle && (
              <a
                href={safeInstagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-apple-ink-muted hover:text-apple-blue flex items-center gap-1 mt-0.5"
              >
                <span>@{safeInstagramHandle}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {isFacebook && category && (
              <p className="text-[13px] text-apple-ink-muted mt-0.5">
                {category}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-apple-ink-muted mt-3">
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
            className={`p-2.5 sm:p-2 rounded-[4px] border transition-colors cursor-pointer ${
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
            onClick={() => setIsDisconnectOpen(true)}
            disabled={isPending}
            className="p-2.5 sm:p-2 rounded-[4px] border border-neutral-200 hover:border-rose-200 hover:bg-rose-50 text-neutral-500 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-50"
            title="Disconnect Channel"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <ConfirmModal
        isOpen={isDisconnectOpen}
        onClose={() => !isPending && setIsDisconnectOpen(false)}
        onConfirm={handleConfirmDisconnect}
        variant="danger"
        isLoading={isPending}
        title={`Disconnect ${channel.account_name}?`}
        description="This removes OAuth access for this channel in Social-Hub. Already-published posts remain live on the platform, and you can reconnect anytime."
        confirmLabel="Disconnect Channel"
        details={[
          { label: "Platform", value: channel.platform.toUpperCase() },
          { label: "Account", value: channel.account_name },
        ]}
      />
    </AppleCard>
  );
};
