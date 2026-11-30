import type { SocialPlatform } from "@/lib/validation/video-preflight";

/**
 * Formats a Date into `YYYY-MM-DDTHH:mm` in local browser time for `<input type="datetime-local">`.
 */
export function formatLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Computes HTML `<input type="datetime-local">` min & max attributes based on selected platforms.
 * Facebook Pages enforce native schedules between 10 minutes and 30 days ahead.
 */
export function getScheduleBounds(platforms: SocialPlatform[]): {
  minAttr: string;
  maxAttr?: string;
  hasFacebookLimit: boolean;
} {
  const hasFacebook = platforms.includes("facebook");
  const minOffsetMs = hasFacebook ? 11 * 60 * 1000 : 5 * 60 * 1000;
  const minAttr = formatLocalDateTimeInput(new Date(Date.now() + minOffsetMs));

  let maxAttr: string | undefined;
  if (hasFacebook) {
    // 30 days minus a 5-minute safety margin so submission never drifts over Meta's 30d cap
    const maxOffsetMs = 30 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000;
    maxAttr = formatLocalDateTimeInput(new Date(Date.now() + maxOffsetMs));
  }

  return {
    minAttr,
    maxAttr,
    hasFacebookLimit: hasFacebook,
  };
}
