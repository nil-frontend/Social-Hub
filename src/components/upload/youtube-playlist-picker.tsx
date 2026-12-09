"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { ListVideo, RefreshCw, AlertTriangle } from "lucide-react";
import type { SocialAccount } from "@/types/database";

export interface YouTubePlaylistOption {
  id: string;
  title: string;
  privacyStatus: string;
  itemCount: number;
}

interface ChannelPlaylistState {
  loading: boolean;
  playlists: YouTubePlaylistOption[];
  error: string | null;
  needsReconnect: boolean;
}

interface YouTubePlaylistPickerProps {
  selectedChannels: SocialAccount[];
  selectedPlaylists: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  variant?: "card" | "embedded";
}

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

  const [stateByChannel, setStateByChannel] = useState<
    Record<string, ChannelPlaylistState>
  >({});
  const fetchedRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());

  const fetchPlaylistsForChannel = async (
    channelId: string,
    forceRefresh = false,
    signal?: AbortSignal
  ) => {
    if (!forceRefresh && (fetchedRef.current.has(channelId) || inFlightRef.current.has(channelId))) {
      return;
    }
    inFlightRef.current.add(channelId);

    setStateByChannel((prev) => ({
      ...prev,
      [channelId]: {
        loading: true,
        playlists: prev[channelId]?.playlists || [],
        error: null,
        needsReconnect: false,
      },
    }));

    try {
      const res = await fetch(
        `/api/youtube/playlists?socialAccountId=${encodeURIComponent(channelId)}`,
        { signal }
      );
      const data = await res.json().catch(() => ({}));

      if (signal?.aborted) return;
      fetchedRef.current.add(channelId);

      if (!res.ok) {
        setStateByChannel((prev) => ({
          ...prev,
          [channelId]: {
            loading: false,
            playlists: [],
            error: data?.error || "Could not load playlists.",
            needsReconnect: Boolean(data?.needsReconnect),
          },
        }));
        return;
      }

      const playlists = Array.isArray(data?.playlists)
        ? (data.playlists as YouTubePlaylistOption[])
        : [];

      setStateByChannel((prev) => ({
        ...prev,
        [channelId]: {
          loading: false,
          playlists,
          error: null,
          needsReconnect: false,
        },
      }));
    } catch (err: any) {
      if (err?.name === "AbortError") {
        // Strict Mode cleanup or unmount aborted before completion; allow clean retry on remount
        return;
      }
      setStateByChannel((prev) => ({
        ...prev,
        [channelId]: {
          loading: false,
          playlists: prev[channelId]?.playlists || [],
          error: "Network error loading playlists.",
          needsReconnect: false,
        },
      }));
    } finally {
      inFlightRef.current.delete(channelId);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    for (const ch of youtubeChannels) {
      if (!fetchedRef.current.has(ch.id)) {
        void fetchPlaylistsForChannel(ch.id, false, controller.signal);
      }
    }
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [youtubeChannels.map((c) => c.id).join(",")]);

  if (youtubeChannels.length === 0) {
    return null;
  }

  const isAnyLoading = youtubeChannels.some((ch) => {
    const s = stateByChannel[ch.id];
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
            YouTube Playlist
          </h4>
        </div>
        <button
          type="button"
          disabled={disabled || isAnyLoading}
          onClick={() => {
            for (const ch of youtubeChannels) {
              fetchedRef.current.delete(ch.id);
              void fetchPlaylistsForChannel(ch.id, true);
            }
          }}
          title="Refresh YouTube playlists"
          className="inline-flex items-center gap-1 text-[11px] text-apple-ink-muted hover:text-apple-ink px-1.5 py-0.5 rounded-[4px] border border-transparent hover:border-apple-hairline transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${isAnyLoading ? "animate-spin" : ""}`} />
          <span>{isAnyLoading ? "Loading..." : "Refresh"}</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {youtubeChannels.map((channel) => {
          const chState = stateByChannel[channel.id];
          const isLoading = !chState || chState.loading;
          const selectedValue = selectedPlaylists[channel.id] || "";

          return (
            <div key={channel.id} className="space-y-1">
              {youtubeChannels.length > 1 && (
                <label className="text-[11px] font-medium text-apple-ink-muted block truncate">
                  {channel.account_name}
                </label>
              )}

              <select
                value={selectedValue}
                disabled={disabled || isLoading}
                onChange={(e) => handleSelectPlaylist(channel.id, e.target.value)}
                aria-label={`Playlist for ${channel.account_name}`}
                className="w-full h-[38px] bg-white border border-neutral-200 rounded-[6px] px-2.5 text-[12.5px] text-neutral-900 outline-none focus:border-neutral-900 disabled:opacity-60 cursor-pointer"
              >
                <option value="">
                  {isLoading
                    ? "Loading playlists..."
                    : chState?.playlists.length === 0
                    ? "No playlists found (Upload only)"
                    : "None (Upload only)"}
                </option>
                {(chState?.playlists || []).map((pl) => (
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
                  <div className="space-y-0.5 min-w-0">
                    <p className="leading-snug">{chState.error}</p>
                    {chState.needsReconnect && (
                      <Link
                        href="/channels"
                        className="inline-block font-medium underline underline-offset-2 text-amber-900"
                      >
                        Go to Channels to reconnect
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-apple-ink-muted leading-snug">
        Videos are added automatically to your selected playlist after upload (works for both instant and scheduled drops).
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
