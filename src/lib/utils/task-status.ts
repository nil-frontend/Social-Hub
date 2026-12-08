import type { Platform } from "@/types/database";

export type EffectiveTaskStatus =
  | "published"
  | "scheduled"
  | "processing"
  | "pending"
  | "failed"
  | "cancelled";

/**
 * Resolves the effective live/scheduled state of a publish task consistently
 * across Calendar, History, and Dashboard.
 *
 * YouTube & Facebook natively publish uploaded scheduled videos once
 * `scheduled_publish_at` passes without calling back to update Postgres,
 * whereas Instagram relies on our background worker to set `published`.
 */
export function resolveEffectiveTaskStatus(params: {
  status: string;
  platform?: Platform | null;
  scheduledPublishAt?: string | null;
  nowMs?: number;
}): EffectiveTaskStatus {
  const nowMs = params.nowMs ?? Date.now();
  const scheduledMs = params.scheduledPublishAt
    ? new Date(params.scheduledPublishAt).getTime()
    : NaN;
  const hasValidSchedule = !Number.isNaN(scheduledMs);
  const isFutureScheduled = hasValidSchedule && scheduledMs > nowMs;
  const isNativeAutoPublisher =
    params.platform === "youtube" || params.platform === "facebook";

  if (params.status === "failed") return "failed";
  if (params.status === "cancelled") return "cancelled";
  if (params.status === "processing" || params.status === "uploading") {
    return "processing";
  }
  if (params.status === "pending") return "pending";

  if (params.status === "published") {
    return isNativeAutoPublisher && isFutureScheduled ? "scheduled" : "published";
  }

  if (params.status === "scheduled") {
    return isNativeAutoPublisher && hasValidSchedule && !isFutureScheduled
      ? "published"
      : "scheduled";
  }

  return "pending";
}
