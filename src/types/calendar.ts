import type { Platform } from "@/types/database";

export type DropStatus = "scheduled" | "published" | "failed";

export interface CalendarDrop {
  id: string; // Unique drop identifier (task id or draft id)
  draftId: string;
  title: string;
  description: string;
  scheduledAt: string; // ISO 8601 string
  platform: Platform;
  channelId?: string | null;
  channelName: string;
  channelAvatarUrl: string | null;
  thumbnailUrl: string | null;
  status: DropStatus;
  platformVideoId?: string | null;
  platformVideoUrl?: string | null;
  errorMessage?: string | null;
  errorCode?: string | null;
  errorStage?: string | null;
  errorDetails?: Record<string, unknown> | null;
  retryCount?: number;
  canRetry?: boolean;
  createdAt: string;
}

export interface CalendarFilter {
  platform?: "all" | Platform;
  status?: "all" | DropStatus;
  search?: string;
  channelId?: string;
}

export type CalendarViewMode = "month" | "week" | "day";
