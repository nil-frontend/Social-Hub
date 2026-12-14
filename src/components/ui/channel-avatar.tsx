"use client";

import { useEffect, useRef, useState } from "react";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type { Platform } from "@/types/database";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Deduplicate avatar refresh requests per channelId across multiple cards on the same page
const inFlightRefreshes = new Map<string, Promise<string | null>>();
const completedRefreshes = new Map<string, { failedUrl: string; freshUrl: string | null }>();

async function refreshChannelAvatarOnce(
  channelId: string,
  failedUrl: string
): Promise<string | null> {
  const cached = completedRefreshes.get(channelId);
  if (cached && cached.failedUrl === failedUrl) {
    return cached.freshUrl;
  }

  const existing = inFlightRefreshes.get(channelId);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    try {
      const res = await fetch(
        `/api/channels/${encodeURIComponent(channelId)}/refresh-avatar`,
        {
          method: "POST",
          credentials: "same-origin",
        }
      );
      if (!res.ok) {
        completedRefreshes.set(channelId, { failedUrl, freshUrl: null });
        return null;
      }
      const data = await res.json().catch(() => null);
      const freshUrl = sanitizeSafeHttpsUrl(data?.avatarUrl);
      const usableUrl = freshUrl && freshUrl !== failedUrl ? freshUrl : null;
      completedRefreshes.set(channelId, { failedUrl, freshUrl: usableUrl });
      return usableUrl;
    } catch {
      completedRefreshes.set(channelId, { failedUrl, freshUrl: null });
      return null;
    } finally {
      inFlightRefreshes.delete(channelId);
    }
  })();

  inFlightRefreshes.set(channelId, promise);
  return promise;
}

export interface ChannelAvatarProps {
  src?: string | null;
  alt: string;
  platform: Platform;
  channelId?: string | null;
  showPlatformBadge?: boolean;
  className?: string;
  imgClassName?: string;
  iconClassName?: string;
  fallbackClassName?: string;
}

/**
 * Renders a connected channel's avatar safely with `no-referrer`, automatic
 * one-shot OAuth CDN URL refresh on expiry, optional corner platform badge,
 * and clean fallback to the official platform icon.
 */
export function ChannelAvatar({
  src,
  alt,
  platform,
  channelId,
  showPlatformBadge = false,
  className = "w-9 h-9 rounded-[6px] border border-neutral-200",
  imgClassName = "w-full h-full object-cover",
  iconClassName = "w-4 h-4",
  fallbackClassName,
}: ChannelAvatarProps) {
  const sanitizedPropSrc = sanitizeSafeHttpsUrl(src);
  const [activeSrc, setActiveSrc] = useState<string | null>(sanitizedPropSrc);
  const [hasError, setHasError] = useState(false);
  const attemptedRefreshRef = useRef(false);
  const mountedRef = useRef(true);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setActiveSrc(sanitizedPropSrc);
    setHasError(false);
    attemptedRefreshRef.current = false;
  }, [sanitizedPropSrc, channelId]);

  const handleImageError = async () => {
    const failedUrl = activeSrc;
    if (
      channelId &&
      failedUrl &&
      !attemptedRefreshRef.current &&
      UUID_REGEX.test(channelId)
    ) {
      attemptedRefreshRef.current = true;
      const freshUrl = await refreshChannelAvatarOnce(channelId, failedUrl);
      if (!mountedRef.current) return;
      if (freshUrl && freshUrl !== failedUrl) {
        setActiveSrc(freshUrl);
        return;
      }
    }
    if (mountedRef.current) {
      setHasError(true);
    }
  };

  useEffect(() => {
    const img = imgRef.current;
    if (activeSrc && !hasError && img && img.complete && img.naturalWidth === 0) {
      void handleImageError();
    }
    // Only re-check when activeSrc or error state transitions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSrc, hasError]);

  const defaultFallbackColors =
    platform === "youtube"
      ? "bg-red-50 text-red-600"
      : platform === "facebook"
      ? "bg-blue-50 text-blue-600"
      : "bg-pink-50 text-pink-600";

  const showImage = Boolean(activeSrc) && !hasError;

  const avatarFrame = (
    <div
      className={`relative overflow-hidden shrink-0 flex items-center justify-center ${
        showImage ? "" : fallbackClassName || defaultFallbackColors
      } ${className}`}
    >
      {showImage ? (
        <img
          ref={imgRef}
          src={activeSrc!}
          alt={alt}
          referrerPolicy="no-referrer"
          decoding="async"
          onError={() => void handleImageError()}
          className={imgClassName}
        />
      ) : (
        <PlatformIcon platform={platform} variant="brand" className={iconClassName} />
      )}
    </div>
  );

  if (!showPlatformBadge) {
    return avatarFrame;
  }

  return (
    <div className="relative inline-flex shrink-0">
      {avatarFrame}
      <span
        aria-hidden="true"
        className="absolute -bottom-1 -right-1 inline-flex items-center justify-center w-4 h-4 rounded-full bg-white border border-neutral-200 shadow-2xs"
      >
        <PlatformIcon platform={platform} variant="brand" className="w-2.5 h-2.5" />
      </span>
    </div>
  );
}
