import React from "react";
import type { Platform } from "@/types/database";

const PLATFORM_PATHS: Record<Platform, { d: string; label: string; brandHex: string }> = {
  youtube: {
    label: "YouTube",
    brandHex: "#FF0000",
    d: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
  },
  facebook: {
    label: "Facebook",
    brandHex: "#1877F2",
    d: "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z",
  },
  instagram: {
    label: "Instagram",
    brandHex: "#E4405F",
    d: "M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.31 1.347 20.642.935 19.852.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.012 4.85.07 1.17.054 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.058 1.265.07 1.647.07 4.85s-.012 3.585-.069 4.849c-.058 1.17-.25 1.805-.415 2.227-.217.562-.477.96-.896 1.382-.419.419-.824.679-1.38.896-.422.164-1.057.36-2.227.413-1.265.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-1.17-.058-1.805-.25-2.227-.415-.562-.217-.96-.477-1.382-.896-.42-.42-.679-.819-.896-1.381-.164-.422-.36-1.057-.413-2.227-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.049-1.17.246-1.805.413-2.227.217-.562.478-.96.896-1.382.42-.419.82-.679 1.382-.896.422-.164 1.057-.36 2.227-.413 1.265-.058 1.644-.07 4.849-.07zM12 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z",
  },
};

export interface PlatformIconProps {
  platform: Platform;
  /**
   * - `brand`: Official single-color brand mark (`#FF0000`, `#1877F2`, `#E4405F`)
   * - `badge`: Crisp rounded square emblem (with official Instagram gradient / YT / FB contrast)
   * - `mono`: Uses `currentColor` from `className`
   */
  variant?: "brand" | "badge" | "mono";
  className?: string;
  badgeClassName?: string;
  iconClassName?: string;
}

/**
 * Renders official YouTube, Facebook, and Instagram brand SVGs consistently across
 * both Server Components and Client Components without external icon bundle overhead.
 */
export function PlatformIcon({
  platform,
  variant = "brand",
  className = "w-4 h-4",
  badgeClassName = "w-5 h-5",
  iconClassName = "w-3.5 h-3.5",
}: PlatformIconProps) {
  const meta = PLATFORM_PATHS[platform] || PLATFORM_PATHS.youtube;

  if (variant === "badge") {
    if (platform === "instagram") {
      return (
        <span
          aria-hidden="true"
          className={`inline-flex items-center justify-center rounded-[5px] bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shrink-0 ${badgeClassName}`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            className={iconClassName}
            aria-hidden="true"
          >
            <path d={meta.d} />
          </svg>
        </span>
      );
    }

    if (platform === "facebook") {
      return (
        <span
          aria-hidden="true"
          className={`inline-flex items-center justify-center rounded-[5px] bg-white border border-blue-200/80 shrink-0 ${badgeClassName}`}
        >
          <svg
            viewBox="0 0 24 24"
            fill={meta.brandHex}
            className={iconClassName}
            aria-hidden="true"
          >
            <path d={meta.d} />
          </svg>
        </span>
      );
    }

    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center rounded-[5px] bg-white border border-red-200/80 shrink-0 ${badgeClassName}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill={meta.brandHex}
          className={iconClassName}
          aria-hidden="true"
        >
          <path d={meta.d} />
        </svg>
      </span>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill={variant === "mono" ? "currentColor" : meta.brandHex}
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d={meta.d} />
    </svg>
  );
}
