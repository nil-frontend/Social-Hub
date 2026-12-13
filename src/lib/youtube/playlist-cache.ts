"use client";

export interface YouTubePlaylistOption {
  id: string;
  title: string;
  privacyStatus: string;
  itemCount: number;
}

export interface ChannelPlaylistState {
  loading: boolean;
  playlists: YouTubePlaylistOption[];
  error: string | null;
  needsReconnect: boolean;
  fetchedAt: number;
}

const PLAYLIST_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const stateMap = new Map<string, ChannelPlaylistState>();
const inFlightMap = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

let cachedVersionSnapshot = 0;

function notifyListeners() {
  cachedVersionSnapshot += 1;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribePlaylistCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPlaylistCacheVersion(): number {
  return cachedVersionSnapshot;
}

export function getChannelPlaylistState(
  channelId: string
): ChannelPlaylistState | undefined {
  return stateMap.get(channelId);
}

async function fetchAndStoreChannelPlaylists(channelId: string): Promise<void> {
  const existingInFlight = inFlightMap.get(channelId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const prev = stateMap.get(channelId);
  stateMap.set(channelId, {
    loading: true,
    playlists: prev?.playlists || [],
    error: null,
    needsReconnect: false,
    fetchedAt: prev?.fetchedAt || 0,
  });
  notifyListeners();

  const promise = (async () => {
    try {
      const res = await fetch(
        `/api/youtube/playlists?socialAccountId=${encodeURIComponent(channelId)}`
      );
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        stateMap.set(channelId, {
          loading: false,
          playlists: prev?.playlists || [],
          error: data?.error || "Could not load playlists.",
          needsReconnect: Boolean(data?.needsReconnect),
          fetchedAt: 0,
        });
        return;
      }

      const playlists = Array.isArray(data?.playlists)
        ? (data.playlists as YouTubePlaylistOption[])
        : [];

      stateMap.set(channelId, {
        loading: false,
        playlists,
        error: null,
        needsReconnect: false,
        fetchedAt: Date.now(),
      });
    } catch {
      stateMap.set(channelId, {
        loading: false,
        playlists: prev?.playlists || [],
        error: "Network error loading playlists.",
        needsReconnect: false,
        fetchedAt: 0,
      });
    } finally {
      inFlightMap.delete(channelId);
      notifyListeners();
    }
  })();

  inFlightMap.set(channelId, promise);
  return promise;
}

/**
 * Ensures playlists are loaded once per active YouTube channel across Single & Batch tabs
 * within the cache TTL, without aborting in-flight fetches on tab switches.
 */
export function ensureChannelPlaylistsLoaded(channelIds: string[]): void {
  const now = Date.now();
  for (const id of channelIds) {
    if (!id) continue;
    if (inFlightMap.has(id)) continue;

    const cached = stateMap.get(id);
    const isFresh =
      Boolean(cached) &&
      !cached!.loading &&
      !cached!.error &&
      now - cached!.fetchedAt < PLAYLIST_CACHE_TTL_MS;

    if (!isFresh) {
      void fetchAndStoreChannelPlaylists(id);
    }
  }
}

export function refreshChannelsPlaylists(channelIds: string[]): void {
  for (const id of channelIds) {
    if (!id) continue;
    void fetchAndStoreChannelPlaylists(id);
  }
}

/**
 * Retries only channels whose cached playlist fetch previously failed,
 * leaving healthy cached entries and unselected channels untouched.
 */
export function retryErroredChannelPlaylists(channelIds: string[]): void {
  const erroredIds = channelIds.filter((id) => {
    if (!id || inFlightMap.has(id)) return false;
    const cached = stateMap.get(id);
    return Boolean(cached && !cached.loading && cached.error);
  });
  if (erroredIds.length > 0) {
    ensureChannelPlaylistsLoaded(erroredIds);
  }
}
