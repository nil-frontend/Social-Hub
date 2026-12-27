export type Platform = "youtube" | "facebook" | "instagram";
export type PrivacyStatus = "public" | "unlisted" | "private";
export type PublishTaskStatus =
  | "pending"
  | "scheduled"
  | "uploading"
  | "processing"
  | "published"
  | "failed"
  | "cancelled";

export type UserRole = "user" | "admin";
export type UserApprovalStatus = "pending" | "approved" | "rejected" | "suspended";
export type InstagramTesterRequestStatus =
  | "pending_admin"
  | "invite_sent"
  | "connected"
  | "rejected";

export type FacebookTesterRequestStatus = InstagramTesterRequestStatus;

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  approval_status: UserApprovalStatus;
  email_confirmed_at: string | null;
  access_starts_at: string | null;
  access_expires_at: string | null;
  restriction_reason: string | null;
  approved_by?: string | null;
  approved_at: string | null;
  dpdp_consent_at?: string | null;
  dpdp_consent_version?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InstagramTesterRequest {
  id: string;
  user_id: string;
  instagram_username: string;
  submitted_input: string;
  status: InstagramTesterRequestStatus;
  admin_note: string | null;
  invited_at: string | null;
  connected_at: string | null;
  reviewed_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FacebookTesterRequest {
  id: string;
  user_id: string;
  facebook_profile_id: string;
  submitted_input: string;
  status: FacebookTesterRequestStatus;
  admin_note: string | null;
  invited_at: string | null;
  connected_at: string | null;
  reviewed_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SocialAccount {
  id: string;
  user_id: string;
  platform: Platform;
  platform_account_id: string; // e.g. YouTube Channel ID
  account_name: string; // e.g. Channel Title
  account_avatar_url: string | null;
  encrypted_access_token?: string;
  encrypted_refresh_token?: string | null;
  token_expires_at: string | null;
  platform_metadata: {
    subscriber_count?: string;
    custom_url?: string;
    description?: string;
    [key: string]: unknown;
  };
  is_active: boolean;
  connected_at: string;
  updated_at: string;
}

export type DraftType = "single" | "batch";

export interface BatchDraftItemPayload {
  title: string;
  filename: string;
  fileSizeBytes: number;
  hook?: string;
  customDescription?: string;
  customTags?: string[];
  hostedVideoUrl?: string;
  scheduledAt: string;
  isCustomTime?: boolean;
}

export interface BatchDraftPayload {
  startDateTime: string;
  intervalPreset: "4h" | "8h" | "12h" | "24h" | "48h" | "weekly";
  batchDefaults: {
    descriptionTemplate: string;
    defaultTags: string[];
    privacyStatus: PrivacyStatus;
    categoryId: string;
  };
  selectedChannelIds: string[];
  youtubePlaylistByChannel: Record<string, string>;
  items: BatchDraftItemPayload[];
}

export interface VideoDraft {
  id: string;
  user_id: string;
  batch_id?: string | null;
  draft_type?: DraftType;
  batch_payload?: BatchDraftPayload | null;
  title: string;
  description: string;
  tags: string[];
  category_id: string;
  privacy_status: PrivacyStatus;
  made_for_kids: boolean;
  scheduled_publish_at: string | null;
  thumbnail_url: string | null;
  original_filename: string | null;
  file_size_bytes: number | null;
  created_at: string;
  updated_at: string;
}

export interface PublishTask {
  id: string;
  user_id: string;
  draft_id: string | null;
  social_account_id: string;
  status: PublishTaskStatus;
  progress_percent: number;
  platform_video_id: string | null;
  platform_video_url: string | null;
  storage_path?: string | null;
  hosted_video_url?: string | null;
  container_id?: string | null;
  scheduled_publish_at?: string | null;
  retry_count?: number;
  next_retry_at?: string | null;
  caption?: string | null;
  error_message: string | null;
  error_code?: string | null;
  error_stage?: string | null;
  error_details?: Record<string, unknown> | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export type ErrorReportType = "bug" | "feature";
export type ErrorReportStatus = "open" | "investigating" | "planned" | "resolved";

export interface ErrorReport {
  id: string;
  user_id: string;
  report_type: ErrorReportType;
  task_id: string | null;
  platform: Platform | null;
  channel_name: string | null;
  route: string | null;
  error_code: string | null;
  title: string;
  error_summary: string | null;
  user_note: string;
  diagnostic_payload: Record<string, unknown>;
  status: ErrorReportStatus;
  admin_note: string | null;
  resolved_by?: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type McpScope =
  | "mcp:read"
  | "mcp:ai"
  | "mcp:write"
  | "mcp:publish"
  | "mcp:delete";

export interface McpApiToken {
  id: string;
  user_id: string;
  name: string;
  token_prefix: string;
  scopes: McpScope[];
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export type McpAuditEventType =
  | "token_created"
  | "token_revoked"
  | "auth_denied"
  | "scope_denied"
  | "tool_call"
  | "tool_error";

export type McpAuditOutcome = "ok" | "denied" | "error";

export interface McpAuditLog {
  id: string;
  user_id: string | null;
  token_id: string | null;
  event_type: McpAuditEventType;
  tool_name: string | null;
  target_id: string | null;
  outcome: McpAuditOutcome;
  details: Record<string, unknown>;
  created_at: string;
}
