/**
 * Staggered Scheduling Math Utility
 *
 * Distributes multiple video releases evenly across a timeline:
 * T_i = T_start + i * delta_t
 */

export type StaggerIntervalPreset =
  | "4h"
  | "8h"
  | "12h"
  | "24h"
  | "48h"
  | "weekly";

export const STAGGER_INTERVAL_HOURS: Record<StaggerIntervalPreset, number> = {
  "4h": 4,
  "8h": 8,
  "12h": 12,
  "24h": 24, // Daily
  "48h": 48, // Every 2 days
  weekly: 168, // Every week
};

export interface StaggerOption {
  id: StaggerIntervalPreset;
  label: string;
  hours: number;
}

export const STAGGER_OPTIONS: StaggerOption[] = [
  { id: "4h", label: "Every 4 Hours", hours: 4 },
  { id: "8h", label: "Every 8 Hours", hours: 8 },
  { id: "12h", label: "Every 12 Hours", hours: 12 },
  { id: "24h", label: "Daily (24h)", hours: 24 },
  { id: "48h", label: "Every 2 Days", hours: 48 },
  { id: "weekly", label: "Weekly (7d)", hours: 168 },
];

/**
 * Calculates an array of ascending ISO-8601 strings staggered by intervalHours.
 */
export function calculateStaggeredDates(
  startDate: Date,
  intervalHours: number,
  count: number
): string[] {
  if (count <= 0) return [];

  const results: string[] = [];
  const startMs = startDate.getTime();
  const intervalMs = intervalHours * 60 * 60 * 1000;

  for (let i = 0; i < count; i++) {
    const scheduledMs = startMs + i * intervalMs;
    results.push(new Date(scheduledMs).toISOString());
  }

  return results;
}

/**
 * Recalculates scheduledAt for queued items using the given start date & interval preset.
 * By default preserves items whose timestamp was manually customized (`isCustomTime: true`),
 * unless `options.resetCustom` is true.
 */
export function applyStaggerToQueue<
  T extends { scheduledAt: string; isCustomTime?: boolean }
>(
  items: T[],
  startDateInput: string | Date,
  preset: StaggerIntervalPreset,
  options?: { resetCustom?: boolean }
): T[] {
  if (items.length === 0) return items;

  const baseDate =
    startDateInput instanceof Date ? startDateInput : new Date(startDateInput);
  if (isNaN(baseDate.getTime())) return items;

  const intervalHours = STAGGER_INTERVAL_HOURS[preset] || 24;
  const staggeredDates = calculateStaggeredDates(
    baseDate,
    intervalHours,
    items.length
  );
  const resetCustom = Boolean(options?.resetCustom);

  return items.map((item, idx) => {
    if (!resetCustom && item.isCustomTime) {
      return item;
    }
    return {
      ...item,
      scheduledAt: staggeredDates[idx],
      ...(resetCustom ? { isCustomTime: false } : {}),
    };
  });
}
