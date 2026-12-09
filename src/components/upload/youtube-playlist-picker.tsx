"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { ChannelAvatar } from "@/components/ui/channel-avatar";
import {
  ensureChannelPlaylistsLoaded,
  getChannelPlaylistState,
  getPlaylistCacheVersion,
  refreshChannelsPlaylists,
  subscribePlaylistCache,
  type YouTubePlaylistOption,
} from "@/lib/youtube/playlist-cache";
import { ListVideo, RefreshCw, AlertTriangle } from "lucide-react";
import type { SocialAccount } from "@/types/database";

export type { YouTubePlaylistOption };

interface YouTubePlaylistPickerProps {
  selectedChannels: SocialAccount[];
  selectedPlaylists: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  variant?: "card" | "embedded";
}

const getServerSnapshot = () => 0;

export const YouTubePlaylistPicker: React.FC<YouTubePlaylistPickerProps> = ({
  selectedChannels,
  selectedPlaylists,
  onChange,
  disabled = false,
  variant = "card",
}) => {
  const youtubeChannels = selectedChannels.filter(
    (c) => c.platform === "youtube"
  );
  const activeYoutubeIds = youtubeChannels
    .filter((c) => c.is_active)
    .map((c) => c.id);
  const activeIdsKey = activeYoutubeIds.join(",");

  // Subscribe cleanly to shared module cache so Single Upload & Bulk Upload share playlists
  useSyncExternalStore(
    subscribePlaylistCache,
    getPlaylistCacheVersion,
    getServerSnapshot
  );

  useEffect(() => {
    if (activeYoutubeIds.length > 0) {
      ensureChannelPlaylistsLoaded(activeYoutubeIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdsKey]);

  if (youtubeChannels.length === 0) {
    return null;
  }

  const isAnyLoading = activeYoutubeIds.some((id) => {
    const s = getChannelPlaylistState(id);
    return !s || s.loading;
  });

  const handleSelectPlaylist = (channelId: string, playlistId: string) => {
    const next = { ...selectedPlaylists };
    if (playlistId) {
      next[channelId] = playlistId;
    } else {
      delete next[channelId];
    }
    onChange(next);
  };

  const innerContent = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ListVideo className="w-4 h-4 text-red-600 shrink-0" />
          <h4 className="text-[13px] font-semibold text-apple-ink truncate">
            YouTube Playlist{youtubeChannels.length > 1 ? "s" : ""}
          </h4>
        </div>
        <button
          type="button"
          disabled={disabled || isAnyLoading || activeYoutubeIds.length === 0}
          onClick={() => refreshChannelsPlaylists(activeYoutubeIds)}
          title="Refresh YouTube playlists"
          className="inline-flex items-center gap-1 text-[11px] text-apple-ink-muted hover:text-apple-ink px-1.5 py-0.5 rounded-[4px] border border-transparent hover:border-apple-hairline transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3 h-3 ${isAnyLoading ? "animate-spin" : ""}`}
          />
          <span>{isAnyLoading ? "Loading..." : "Refresh"}</span>
        </button>
      </div>

      <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-0.5">
        {youtubeChannels.map((channel) => {
          if (!channel.is_active) {
            return (
              <div
                key={channel.id}
                className="p-2.5 rounded-[6px] bg-amber-50 border border-amber-200 text-[11px] text-amber-800 space-y-1"
              >
                <div className="flex items-center gap-1.5 font-medium text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span className="truncate">{channel.account_name} (Inactive)</span>
                </div>
                <p>
                  Channel is disconnected.{" "}
                  <Link href="/channels" className="underline font-medium">
                    Reconnect in Channels
                  </Link>
                </p>
              </div>
            );
          }

          const chState = getChannelPlaylistState(channel.id);
          const isLoading = !chState || chState.loading;
          const playlists = chState?.playlists || [];
          const selectedValue = selectedPlaylists[channel.id] || "";
          const hasSelectedValueMissing =
            Boolean(selectedValue) &&
            !isLoading &&
            !chState?.error &&
            !playlists.some((p) => p.id === selectedValue);

          return (
            <div key={channel.id} className="space-y-1">
              {youtubeChannels.length > 1 && (
                <div className="flex items-center gap-1.5 min-w-0">
                  <ChannelAvatar
                    src={channel.account_avatar_url}
                    alt={channel.account_name}
                    platform="youtube"
                    channelId={channel.id}
                    className="w-4 h-4 rounded-[3px] shrink-0"
                    iconClassName="w-2.5 h-2.5"
                  />
                  <label className="text-[11px] font-medium text-apple-ink-muted block truncate">
                    {channel.account_name}
                  </label>
                </div>
              )}

              <select
                value={hasSelectedValueMissing ? "" : selectedValue}
                disabled={disabled || isLoading}
                onChange={(e) =>
                  handleSelectPlaylist(channel.id, e.target.value)
                }
                aria-label={`Playlist for ${channel.account_name}`}
                className="w-full h-[38px] bg-white border border-neutral-200 rounded-[6px] px-2.5 text-[12.5px] text-neutral-900 outline-none focus:border-neutral-900 disabled:opacity-60 cursor-pointer"
              >
                <option value="">
                  {isLoading
                    ? "Loading playlists..."
                    : playlists.length === 0
                    ? "No playlists found (Upload only)"
                    : "None (Upload only)"}
                </option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.title} ({pl.itemCount}{" "}
                    {pl.itemCount === 1 ? "video" : "videos"} ·{" "}
                    {pl.privacyStatus})
                  </option>
                ))}
              </select>

              {chState?.error && (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-[4px] px-2 py-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <p className="leading-snug">{chState.error}</p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {chState.needsReconnect ? (
                        <Link
                          href="/channels"
                          className="font-medium underline underline-offset-2 text-amber-900"
                        >
                          Go to Channels to reconnect
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => refreshChannelsPlaylists([channel.id])}
                          className="font-medium underline underline-offset-2 text-amber-900 cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-apple-ink-muted leading-snug">
        Videos are added automatically to each channel&apos;s chosen playlist after upload (works for both instant and scheduled drops).
      </p>
    </div>
  );

  if (variant === "embedded") {
    return (
      <div className="p-3.5 rounded-xl bg-apple-parchment/50 border border-apple-hairline">
        {innerContent}
      </div>
    );
  }

  return (
    <AppleCard variant="canvas" className="p-4 sm:p-5 shadow-apple-soft">
      {innerContent}
    </AppleCard>
  );
};
