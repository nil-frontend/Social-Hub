import type { Platform, PrivacyStatus } from "@/types/database";

export type BatchTaskEffectiveStatus =
  | "pending"
  | "uploading"
  | "processing"
  | "scheduled"
  | "published"
  | "failed"
  | "cancelled";

export interface ScheduledBatchTaskInfo {
  taskId: string;
  socialAccountId: string;
  platform: Platform;
  channelName: string;
  channelAvatarUrl: string | null;
  status: BatchTaskEffectiveStatus;
  rawStatus: string;
  scheduledPublishAt: string | null;
  platformVideoId: string | null;
  platformVideoUrl: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  errorStage: string | null;
  retryCount: number;
  hasMediaBackup: boolean;
  isLive: boolean;
  isInFlight: boolean;
  canEditMetadata: boolean;
  canEditThumbnail: boolean;
  canReschedule: boolean;
  canCancel: boolean;
}

export interface ScheduledBatchItem {
  draftId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacyStatus: PrivacyStatus;
  originalFilename: string | null;
  scheduledPublishAt: string | null;
  createdAt: string;
  tasks: ScheduledBatchTaskInfo[];
  status: "scheduled" | "live" | "partial_live" | "processing" | "failed" | "mixed";
  isEditable: boolean;
  hasEditableYouTube: boolean;
  editableYouTubeTask: {
    taskId: string;
    socialAccountId: string;
    videoId: string;
    channelName: string;
  } | null;
  hasLivePlatform: boolean;
  hasInFlightPlatform: boolean;
  canReschedule: boolean;
}

export interface ScheduledBatchGroup {
  batchKey: string;
  isLegacyGrouped: boolean;
  title: string;
  createdAt: string;
  firstScheduledAt: string | null;
  lastScheduledAt: string | null;
  totalVideos: number;
  scheduledCount: number;
  liveCount: number;
  partialLiveCount: number;
  failedCount: number;
  processingCount: number;
  editableCount: number;
  scheduledTaskCount: number;
  liveTaskCount: number;
  failedTaskCount: number;
  inFlightTaskCount: number;
  channels: {
    id: string;
    name: string;
    platform: Platform;
    avatarUrl: string | null;
  }[];
  items: ScheduledBatchItem[];
}
