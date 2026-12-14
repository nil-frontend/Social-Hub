import type { SocialPlatform } from "@/lib/validation/video-preflight";

export interface PlatformScheduleRule {
  platform: SocialPlatform;
  label: string;
  minMinutes: number;
  maxDays: number | null;
  windowLabel: string;
  summary: string;
}

export const PLATFORM_SCHEDULE_RULES: Record<SocialPlatform, PlatformScheduleRule> = {
  youtube: {
    platform: "youtube",
    label: "YouTube",
    minMinutes: 15,
    maxDays: null,
    windowLabel: "≥ 15 min ahead",
    summary:
      "Uploaded as Private with publishAt. Google recommends at least 15 minutes ahead so transcoding and Content ID checks complete before launch.",
  },
  facebook: {
    platform: "facebook",
    label: "Facebook Pages",
    minMinutes: 10,
    maxDays: 30,
    windowLabel: "10 min – 30 days ahead",
    summary:
      "Meta Graph API strictly enforces native scheduled_publish_time between 10 minutes and 30 days from upload.",
  },
  instagram: {
    platform: "instagram",
    label: "Instagram Reels",
    minMinutes: 5,
    maxDays: null,
    windowLabel: "≥ 5 min ahead",
    summary:
      "Queued via 1-minute cron dispatcher plus Meta Reel container creation and video encoding.",
  },
};

export interface ScheduleBounds {
  minMinutesRequired: number;
  minDate: Date;
  minAttr: string;
  maxDate?: Date;
  maxAttr?: string;
  hasFacebookLimit: boolean;
  hasYouTubeLimit: boolean;
  hasInstagramLimit: boolean;
}

export interface ScheduleValidationResult {
  valid: boolean;
  isMissing: boolean;
  isPast: boolean;
  isTooSoon: boolean;
  isTooFar: boolean;
  minMinutesRequired: number;
  earliestValidDate: Date;
  earliestValidLocalInput: string;
  earliestValidIso: string;
  error: string | null;
}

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
 * Computes strictest required future buffer (in minutes) across selected platforms.
 */
export function getRequiredMinScheduleMinutes(platforms: SocialPlatform[]): number {
  if (platforms.length === 0) return 5;
  return platforms.reduce(
    (maxMin, p) => Math.max(maxMin, PLATFORM_SCHEDULE_RULES[p]?.minMinutes ?? 5),
    5
  );
}

/**
 * Computes HTML `<input type="datetime-local">` min & max attributes based on selected platforms.
 */
export function getScheduleBounds(
  platforms: SocialPlatform[],
  nowMs: number = Date.now()
): ScheduleBounds {
  const hasFacebook = platforms.includes("facebook");
  const hasYouTube = platforms.includes("youtube");
  const hasInstagram = platforms.includes("instagram");
  const minMinutesRequired = getRequiredMinScheduleMinutes(platforms);

  // Add +1 minute margin above the strict threshold so minor form-fill drift stays valid
  const minDate = new Date(nowMs + (minMinutesRequired + 1) * 60 * 1000);
  const minAttr = formatLocalDateTimeInput(minDate);

  let maxDate: Date | undefined;
  let maxAttr: string | undefined;
  if (hasFacebook) {
    // 30 days minus a 5-minute safety margin so submission never drifts over Meta's 30d cap
    const maxOffsetMs = 30 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000;
    maxDate = new Date(nowMs + maxOffsetMs);
    maxAttr = formatLocalDateTimeInput(maxDate);
  }

  return {
    minMinutesRequired,
    minDate,
    minAttr,
    maxDate,
    maxAttr,
    hasFacebookLimit: hasFacebook,
    hasYouTubeLimit: hasYouTube,
    hasInstagramLimit: hasInstagram,
  };
}

/**
 * Returns a comfortable default future `YYYY-MM-DDTHH:mm` local string (+20m or strictest +5m).
 */
export function getDefaultFutureScheduleDateTime(
  platforms: SocialPlatform[],
  nowMs: number = Date.now()
): string {
  const minMinutes = getRequiredMinScheduleMinutes(platforms);
  const offsetMinutes = Math.max(20, minMinutes + 5);
  return formatLocalDateTimeInput(new Date(nowMs + offsetMinutes * 60 * 1000));
}

/**
 * Validates any date string (ISO or `YYYY-MM-DDTHH:mm`) against selected platform rules
 * and rejects past dates or windows too close to current time.
 */
export function validateScheduleTimestamp(
  dateValue: string | null | undefined,
  platforms: SocialPlatform[],
  nowMs: number = Date.now()
): ScheduleValidationResult {
  const bounds = getScheduleBounds(platforms, nowMs);
  const earliestValidIso = bounds.minDate.toISOString();

  if (!dateValue || !dateValue.trim()) {
    return {
      valid: false,
      isMissing: true,
      isPast: false,
      isTooSoon: false,
      isTooFar: false,
      minMinutesRequired: bounds.minMinutesRequired,
      earliestValidDate: bounds.minDate,
      earliestValidLocalInput: bounds.minAttr,
      earliestValidIso,
      error: "Please select a future release date and time.",
    };
  }

  const parsed = new Date(dateValue);
  const targetMs = parsed.getTime();
  if (Number.isNaN(targetMs)) {
    return {
      valid: false,
      isMissing: true,
      isPast: false,
      isTooSoon: false,
      isTooFar: false,
      minMinutesRequired: bounds.minMinutesRequired,
      earliestValidDate: bounds.minDate,
      earliestValidLocalInput: bounds.minAttr,
      earliestValidIso,
      error: "Please enter a valid date and time.",
    };
  }

  const diffMs = targetMs - nowMs;
  const earliestReadable = bounds.minDate.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  if (diffMs <= 0) {
    return {
      valid: false,
      isMissing: false,
      isPast: true,
      isTooSoon: false,
      isTooFar: false,
      minMinutesRequired: bounds.minMinutesRequired,
      earliestValidDate: bounds.minDate,
      earliestValidLocalInput: bounds.minAttr,
      earliestValidIso,
      error: `Past date & time cannot be scheduled. Choose at least ${bounds.minMinutesRequired} min ahead (earliest: ${earliestReadable}).`,
    };
  }

  // Allow 15s clock drift grace inside UI comparisons so `minAttr` picked 10s ago stays accepted
  const requiredMs = bounds.minMinutesRequired * 60 * 1000 - 15_000;
  if (diffMs < requiredMs) {
    const strictPlatform = bounds.hasYouTubeLimit
      ? "YouTube"
      : bounds.hasFacebookLimit
      ? "Facebook Pages"
      : bounds.hasInstagramLimit
      ? "Instagram Reels"
      : "Selected channels";

    return {
      valid: false,
      isMissing: false,
      isPast: false,
      isTooSoon: true,
      isTooFar: false,
      minMinutesRequired: bounds.minMinutesRequired,
      earliestValidDate: bounds.minDate,
      earliestValidLocalInput: bounds.minAttr,
      earliestValidIso,
      error: `${strictPlatform} requires scheduling at least ${bounds.minMinutesRequired} minutes ahead (earliest: ${earliestReadable}).`,
    };
  }

  if (bounds.hasFacebookLimit && diffMs > 30 * 24 * 60 * 60 * 1000) {
    return {
      valid: false,
      isMissing: false,
      isPast: false,
      isTooSoon: false,
      isTooFar: true,
      minMinutesRequired: bounds.minMinutesRequired,
      earliestValidDate: bounds.minDate,
      earliestValidLocalInput: bounds.minAttr,
      earliestValidIso,
      error: "Facebook Pages native scheduling supports up to 30 days ahead.",
    };
  }

  return {
    valid: true,
    isMissing: false,
    isPast: false,
    isTooSoon: false,
    isTooFar: false,
    minMinutesRequired: bounds.minMinutesRequired,
    earliestValidDate: bounds.minDate,
    earliestValidLocalInput: bounds.minAttr,
    earliestValidIso,
    error: null,
  };
}
