import type {
  ReleaseSlot,
  TimeRangeOption,
  TimelinePoint,
  VideoAnalyticsItem,
} from "@/types/analytics";

export const STARTER_RELEASE_SLOTS: ReleaseSlot[] = [
  {
    day: "Tuesday",
    timeSlot: "6:00 PM - 8:30 PM",
    score: 94,
    recommended: true,
    isEstimated: true,
  },
  {
    day: "Thursday",
    timeSlot: "7:00 PM - 9:00 PM",
    score: 88,
    recommended: true,
    isEstimated: true,
  },
  {
    day: "Saturday",
    timeSlot: "11:00 AM - 1:30 PM",
    score: 82,
    recommended: false,
    isEstimated: true,
  },
];

const RELEASE_WINDOWS: { label: string; match: (hour: number) => boolean }[] = [
  { label: "6:00 AM - 9:00 AM", match: (h) => h >= 6 && h < 9 },
  { label: "9:00 AM - 12:00 PM", match: (h) => h >= 9 && h < 12 },
  { label: "12:00 PM - 3:00 PM", match: (h) => h >= 12 && h < 15 },
  { label: "3:00 PM - 6:00 PM", match: (h) => h >= 15 && h < 18 },
  { label: "6:00 PM - 9:00 PM", match: (h) => h >= 18 && h < 21 },
  { label: "9:00 PM - 12:00 AM", match: (h) => h >= 21 || h < 6 },
];

export function sanitizeTimeZone(rawTimeZone?: string): string {
  if (!rawTimeZone || typeof rawTimeZone !== "string" || rawTimeZone.length > 64) {
    return "UTC";
  }
  try {
    Intl.DateTimeFormat("en-US", { timeZone: rawTimeZone });
    return rawTimeZone;
  } catch {
    return "UTC";
  }
}

function getDayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getShortDayLabel(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(date);
}

function resolveTimelineDaysCount(
  videos: VideoAnalyticsItem[],
  timeRange: TimeRangeOption
): number {
  if (timeRange === "7d") return 7;
  if (timeRange === "30d") return 30;
  if (timeRange === "90d") return 90;

  let earliestMs = Date.now();
  for (const v of videos) {
    const ms = new Date(v.publishedAt).getTime();
    if (!Number.isNaN(ms) && ms < earliestMs) {
      earliestMs = ms;
    }
  }
  const spanDays = Math.ceil((Date.now() - earliestMs) / (24 * 3600 * 1000)) + 1;
  return Math.min(365, Math.max(30, spanDays));
}

export function buildDailyTimeline(
  videos: VideoAnalyticsItem[],
  timeRange: TimeRangeOption,
  requestedTimeZone?: string
): TimelinePoint[] {
  const timeZone = sanitizeTimeZone(requestedTimeZone);
  const daysCount = resolveTimelineDaysCount(videos, timeRange);
  const now = Date.now();
  const timeline: TimelinePoint[] = [];

  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now - i * 24 * 3600 * 1000);
    timeline.push({
      date: getShortDayLabel(d, timeZone),
      rawDate: getDayKey(d, timeZone),
      youtube: 0,
      facebook: 0,
      instagram: 0,
      total: 0,
    });
  }

  const byRawDate: Record<string, TimelinePoint> = {};
  for (const pt of timeline) {
    byRawDate[pt.rawDate] = pt;
  }

  for (const v of videos) {
    const d = new Date(v.publishedAt);
    if (Number.isNaN(d.getTime())) continue;
    const rawKey = getDayKey(d, timeZone);

    if (byRawDate[rawKey]) {
      byRawDate[rawKey][v.platform] += v.views;
      byRawDate[rawKey].total += v.views;
    }
  }

  return timeline;
}

export function computeOptimalReleaseSlots(
  videos: VideoAnalyticsItem[],
  requestedTimeZone?: string
): { slots: ReleaseSlot[]; derivedFromData: boolean } {
  const timeZone = sanitizeTimeZone(requestedTimeZone);
  const scoredVideos = videos.filter(
    (v) => v.views > 0 || v.likes > 0 || v.comments > 0 || v.shares > 0
  );

  if (scoredVideos.length < 3) {
    return { slots: STARTER_RELEASE_SLOTS, derivedFromData: false };
  }

  const dayFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  });
  const hourFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hour12: false,
  });

  const buckets = new Map<
    string,
    { day: string; timeSlot: string; totalWeight: number; count: number }
  >();

  for (const v of scoredVideos) {
    const d = new Date(v.publishedAt);
    if (Number.isNaN(d.getTime())) continue;

    const day = dayFormatter.format(d);
    const hourNum = Number(hourFormatter.format(d)) % 24;
    const windowObj =
      RELEASE_WINDOWS.find((w) => w.match(hourNum)) || RELEASE_WINDOWS[2];

    const key = `${day}|${windowObj.label}`;
    const weight = v.views + v.likes * 6 + v.comments * 12 + v.shares * 15;
    const existing = buckets.get(key) || {
      day,
      timeSlot: windowObj.label,
      totalWeight: 0,
      count: 0,
    };
    existing.totalWeight += weight;
    existing.count += 1;
    buckets.set(key, existing);
  }

  const ranked = Array.from(buckets.values())
    .map((b) => ({
      day: b.day,
      timeSlot: b.timeSlot,
      avgWeight: b.totalWeight / b.count,
    }))
    .sort((a, b) => b.avgWeight - a.avgWeight);

  if (ranked.length === 0) {
    return { slots: STARTER_RELEASE_SLOTS, derivedFromData: false };
  }

  const topWeight = Math.max(ranked[0].avgWeight, 1);
  const top3: ReleaseSlot[] = ranked.slice(0, 3).map((entry, idx) => ({
    day: entry.day,
    timeSlot: entry.timeSlot,
    score: Math.max(55, Math.min(99, Math.round((entry.avgWeight / topWeight) * 96))),
    recommended: idx < 2,
    isEstimated: false,
  }));

  return { slots: top3, derivedFromData: true };
}
