import { createAdminClient } from "@/lib/supabase/admin";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import {
  fetchYouTubeChannelInsights,
  fetchYouTubeRecentChannelVideos,
  fetchYouTubeVideoRetentionCurve,
  fetchYouTubeVideoStats,
} from "@/lib/analytics/youtube-stats";
import {
  fetchFacebookPageInsights,
  fetchFacebookVideoStats,
  fetchInstagramAccountInsights,
  fetchInstagramReelStats,
  fetchMetaRecentChannelMedia,
} from "@/lib/analytics/meta-stats";
import {
  buildDailyTimeline,
  computeOptimalReleaseSlots,
  sanitizeTimeZone,
  STARTER_RELEASE_SLOTS,
} from "@/lib/analytics/time-buckets";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
  SUPABASE_FREE_FILE_LIMIT_BYTES,
  sanitizeSafeHttpUrl,
} from "@/lib/storage/hosted-url";
import { resolveEffectiveTaskStatus } from "@/lib/utils/task-status";
import { getUploadErrorHint } from "@/lib/utils/error-hints";
import { redactSecretText } from "@/lib/utils/error-sanitizer";
import { PLATFORM_SCHEDULE_RULES } from "@/lib/utils/schedule-bounds";
import {
  DEFAULT_MAX_SINGLE_TAG_CHARS,
  DEFAULT_MAX_TAG_COUNT,
  DEFAULT_MAX_YOUTUBE_TOTAL_CHARS,
} from "@/lib/utils/tags";
import { uuidSchema } from "@/lib/validation/schemas";
import type { Platform } from "@/types/database";
import type { PlatformShare, TimeRangeOption, VideoAnalyticsItem } from "@/types/analytics";

const SAFE_CHANNEL_COLUMNS =
  "id, platform, platform_account_id, account_name, account_avatar_url, token_expires_at, platform_metadata, is_active, connected_at, updated_at";

const SAFE_DRAFT_COLUMNS =
  "id, batch_id, draft_type, batch_payload, title, description, tags, category_id, privacy_status, made_for_kids, scheduled_publish_at, original_filename, file_size_bytes, created_at, updated_at";

const SAFE_ERROR_REPORT_COLUMNS =
  "id, report_type, task_id, platform, channel_name, route, error_code, title, error_summary, user_note, status, admin_note, resolved_at, created_at, updated_at";

const ACTIVE_OR_DONE_TASK_STATUSES = new Set([
  "published",
  "scheduled",
  "uploading",
  "processing",
]);

const LEGACY_BATCH_MAX_GAP_MS = 4 * 60 * 1000;
const YOUTUBE_PLAYLISTS_URL = "https://www.googleapis.com/youtube/v3/playlists";

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? val[0] ?? null : val;
}

function isValidBatchKey(key: string): boolean {
  if (uuidSchema.safeParse(key).success) return true;
  if (key.startsWith("legacy-")) {
    return uuidSchema.safeParse(key.slice("legacy-".length)).success;
  }
  return false;
}

/**
 * 1. Connected Social Channels (excludes encrypted token columns)
 */
export async function listChannelsForUser(
  userId: string,
  opts?: { platform?: Platform; activeOnly?: boolean }
) {
  const admin = createAdminClient();
  let query = admin
    .from("social_accounts")
    .select(SAFE_CHANNEL_COLUMNS)
    .eq("user_id", userId)
    .order("connected_at", { ascending: false })
    .limit(50);

  if (opts?.platform) query = query.eq("platform", opts.platform);
  if (opts?.activeOnly) query = query.eq("is_active", true);

  const { data, error } = await query;
  if (error) {
    throw new Error("Failed to load connected channels.");
  }

  return (data || []).map((ch) => ({
    id: ch.id,
    platform: ch.platform as Platform,
    platformAccountId: ch.platform_account_id,
    accountName: ch.account_name,
    avatarUrl: sanitizeSafeHttpUrl(ch.account_avatar_url),
    isActive: ch.is_active,
    tokenExpiresAt: ch.token_expires_at,
    connectedAt: ch.connected_at,
    updatedAt: ch.updated_at,
  }));
}

/**
 * 2. YouTube Playlists for an owned YouTube channel
 */
export async function getYouTubePlaylistsForUser(
  userId: string,
  socialAccountId: string
) {
  const rl = await checkRateLimit(
    RATE_LIMITS.YOUTUBE_PLAYLISTS_READ,
    `user:${userId}:yt_playlists`
  );
  if (!rl.allowed) {
    throw new Error(`YouTube playlist rate limit reached. Retry in ${rl.retryAfterSeconds}s.`);
  }

  const accessToken = await getValidAccessToken(socialAccountId, userId);
  const playlists: Array<{
    id: string;
    title: string;
    privacyStatus: string;
    itemCount: number;
  }> = [];

  let pageToken: string | undefined;
  for (let page = 0; page < 4; page++) {
    const url = new URL(YOUTUBE_PLAYLISTS_URL);
    url.searchParams.set("part", "snippet,contentDetails,status");
    url.searchParams.set("mine", "true");
    url.searchParams.set("maxResults", "50");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "YouTube playlist access denied or scope missing. Reconnect this channel in Channels."
        );
      }
      throw new Error(`YouTube API returned HTTP ${res.status} while listing playlists.`);
    }

    const json = await res.json().catch(() => null);
    if (!json || typeof json !== "object") {
      throw new Error("YouTube API returned an invalid JSON payload while listing playlists.");
    }
    const items = Array.isArray(json?.items) ? json.items : [];
    for (const item of items) {
      if (!item?.id || typeof item.id !== "string") continue;
      playlists.push({
        id: item.id,
        title:
          typeof item?.snippet?.title === "string" && item.snippet.title.trim()
            ? item.snippet.title.trim()
            : "Untitled Playlist",
        privacyStatus:
          typeof item?.status?.privacyStatus === "string"
            ? item.status.privacyStatus
            : "private",
        itemCount:
          typeof item?.contentDetails?.itemCount === "number"
            ? item.contentDetails.itemCount
            : 0,
      });
    }

    if (typeof json?.nextPageToken === "string" && json.nextPageToken) {
      pageToken = json.nextPageToken;
    } else {
      break;
    }
  }

  return playlists;
}

/**
 * 3. Saved un-dispatched drafts (single & unified batch drafts)
 */
export async function listDraftsForUser(
  userId: string,
  opts?: { draftType?: "single" | "batch"; limit?: number }
) {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 25)));
  const admin = createAdminClient();

  let query = admin
    .from("video_drafts")
    .select(`${SAFE_DRAFT_COLUMNS}, publish_tasks(status)`)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (opts?.draftType) {
    query = query.eq("draft_type", opts.draftType);
  }

  const { data, error } = await query;
  if (error) throw new Error("Failed to load drafts.");

  const results: Array<Record<string, unknown>> = [];
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const tasks = Array.isArray(row.publish_tasks)
      ? (row.publish_tasks as Array<{ status: string }>)
      : [];
    if (tasks.some((t) => ACTIVE_OR_DONE_TASK_STATUSES.has(t.status))) {
      continue;
    }

    const batchPayload = row.batch_payload as
      | { items?: unknown[]; intervalPreset?: string; selectedChannelIds?: string[] }
      | null
      | undefined;

    results.push({
      id: row.id,
      draftType: row.draft_type || "single",
      title: row.title,
      description: row.description || "",
      tags: Array.isArray(row.tags) ? row.tags : [],
      categoryId: row.category_id || "22",
      privacyStatus: row.privacy_status || "public",
      scheduledPublishAt: row.scheduled_publish_at || null,
      originalFilename: row.original_filename || null,
      fileSizeBytes: row.file_size_bytes ?? null,
      batchItemCount: Array.isArray(batchPayload?.items)
        ? batchPayload.items.length
        : undefined,
      intervalPreset: batchPayload?.intervalPreset,
      updatedAt: row.updated_at,
    });

    if (results.length >= safeLimit) break;
  }

  return results;
}

/**
 * 4. Calendar Drops (effective scheduled/published/failed parity)
 */
export async function listCalendarDropsForUser(
  userId: string,
  opts?: {
    from?: string;
    to?: string;
    platform?: Platform;
    status?: "scheduled" | "published" | "failed";
    limit?: number;
  }
) {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 100)));
  const fromMs = opts?.from ? new Date(opts.from).getTime() : NaN;
  const toMs = opts?.to ? new Date(opts.to).getTime() : NaN;

  const admin = createAdminClient();
  let draftsQuery = admin
    .from("video_drafts")
    .select(`
      id,
      title,
      scheduled_publish_at,
      created_at,
      publish_tasks (
        id,
        social_account_id,
        status,
        scheduled_publish_at,
        platform_video_id,
        platform_video_url,
        error_message,
        error_code,
        error_stage,
        retry_count,
        social_accounts (
          id,
          account_name,
          platform
        )
      )
    `)
    .eq("user_id", userId)
    .not("scheduled_publish_at", "is", null);

  // Push date range into SQL (with +-24h buffer for per-task schedule overrides)
  // so creators with >250 historical drops still see all upcoming scheduled releases.
  if (!Number.isNaN(fromMs)) {
    draftsQuery = draftsQuery.gte(
      "scheduled_publish_at",
      new Date(fromMs - 24 * 3600 * 1000).toISOString()
    );
  }
  if (!Number.isNaN(toMs)) {
    draftsQuery = draftsQuery.lte(
      "scheduled_publish_at",
      new Date(toMs + 24 * 3600 * 1000).toISOString()
    );
  }

  const { data: drafts, error } = await draftsQuery
    .order("scheduled_publish_at", { ascending: !Number.isNaN(fromMs) })
    .limit(500);

  if (error) throw new Error("Failed to load calendar drops.");

  const nowMs = Date.now();
  const drops: Array<Record<string, unknown>> = [];

  for (const draft of (drafts || []) as Array<Record<string, unknown>>) {
    const tasks = (
      Array.isArray(draft.publish_tasks) ? draft.publish_tasks : []
    ) as Array<Record<string, unknown>>;

    for (const task of tasks) {
      if (task.status === "cancelled") continue;
      const acc = unwrapSingle<{ id: string; account_name: string; platform: string }>(
        task.social_accounts as { id: string; account_name: string; platform: string } | null
      );
      const platform = (acc?.platform as Platform) || "youtube";
      const scheduledAt = (task.scheduled_publish_at ||
        draft.scheduled_publish_at) as string | null;
      const scheduledMs = scheduledAt ? new Date(scheduledAt).getTime() : NaN;

      if (!Number.isNaN(fromMs) && (!Number.isNaN(scheduledMs) ? scheduledMs < fromMs : true)) {
        continue;
      }
      if (!Number.isNaN(toMs) && (!Number.isNaN(scheduledMs) ? scheduledMs > toMs : true)) {
        continue;
      }

      const resolved = resolveEffectiveTaskStatus({
        status: String(task.status || "pending"),
        platform,
        scheduledPublishAt: scheduledAt,
        nowMs,
      });
      const status =
        resolved === "failed"
          ? "failed"
          : resolved === "published"
          ? "published"
          : "scheduled";

      if (opts?.platform && platform !== opts.platform) continue;
      if (opts?.status && status !== opts.status) continue;

      const watchUrl = sanitizeSafeHttpUrl(
        (task.platform_video_url as string | null) ||
          (task.platform_video_id && platform === "youtube"
            ? `https://youtu.be/${encodeURIComponent(String(task.platform_video_id))}`
            : null)
      );

      drops.push({
        taskId: task.id,
        draftId: draft.id,
        title: draft.title || "Untitled Video",
        scheduledAt,
        platform,
        channelId: acc?.id || task.social_account_id,
        channelName: acc?.account_name || "Connected Channel",
        status,
        watchUrl,
        errorCode: task.error_code ?? null,
        errorStage: task.error_stage ?? null,
        errorMessage: redactSecretText(task.error_message as string | null, 500),
        retryCount: task.retry_count ?? 0,
      });
    }
  }

  drops.sort(
    (a, b) =>
      new Date(String(a.scheduledAt || 0)).getTime() -
      new Date(String(b.scheduledAt || 0)).getTime()
  );
  return drops.slice(0, safeLimit);
}

/**
 * 5. Paginated Publish History
 */
export async function listPublishHistoryForUser(
  userId: string,
  opts?: {
    page?: number;
    pageSize?: number;
    platform?: Platform;
    status?: string;
  }
) {
  const safePageSize = Math.min(50, Math.max(1, Math.floor(opts?.pageSize ?? 20)));
  const safePage = Math.min(1000, Math.max(1, Math.floor(opts?.page ?? 1)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  const hasPostFilter = Boolean(opts?.platform || opts?.status);
  const admin = createAdminClient();

  let historyQuery = admin
    .from("publish_tasks")
    .select(
      `
      id,
      draft_id,
      social_account_id,
      status,
      progress_percent,
      platform_video_id,
      platform_video_url,
      scheduled_publish_at,
      retry_count,
      error_message,
      error_code,
      error_stage,
      created_at,
      completed_at,
      storage_path,
      hosted_video_url,
      social_accounts ( account_name, platform ),
      video_drafts ( title, scheduled_publish_at )
    `,
      hasPostFilter ? undefined : { count: "exact" }
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  // When filtering by platform or derived effective status, filter across recent rows
  // BEFORE slicing page/pageSize so matching items on later pages are not hidden.
  if (hasPostFilter) {
    historyQuery = historyQuery.limit(500);
  } else {
    historyQuery = historyQuery.range(from, to);
  }

  const { data, count, error } = await historyQuery;

  if (error) throw new Error("Failed to load publish history.");

  const nowMs = Date.now();
  const mappedAndFiltered = ((data || []) as Array<Record<string, unknown>>)
    .map((row) => {
      const acc = unwrapSingle<{ account_name: string; platform: string }>(
        row.social_accounts as { account_name: string; platform: string } | null
      );
      const draft = unwrapSingle<{ title: string; scheduled_publish_at: string | null }>(
        row.video_drafts as { title: string; scheduled_publish_at: string | null } | null
      );
      const platform = (acc?.platform as Platform) || "youtube";
      const scheduledAt = (row.scheduled_publish_at ||
        draft?.scheduled_publish_at ||
        null) as string | null;
      const effectiveStatus = resolveEffectiveTaskStatus({
        status: String(row.status || "pending"),
        platform,
        scheduledPublishAt: scheduledAt,
        nowMs,
      });
      const errorMessage = redactSecretText(row.error_message as string | null, 500);
      const watchUrl = sanitizeSafeHttpUrl(
        (row.platform_video_url as string | null) ||
          (row.platform_video_id && platform === "youtube"
            ? `https://youtu.be/${encodeURIComponent(String(row.platform_video_id))}`
            : null)
      );

      return {
        taskId: row.id as string,
        draftId: (row.draft_id as string | null) ?? null,
        title: draft?.title || "Untitled Video",
        platform,
        channelName: acc?.account_name || "Connected Channel",
        status: effectiveStatus,
        rawStatus: row.status as string,
        scheduledPublishAt: scheduledAt,
        createdAt: row.created_at as string,
        watchUrl,
        retryCount: (row.retry_count as number) ?? 0,
        canRetryInstagram:
          effectiveStatus === "failed" &&
          platform === "instagram" &&
          Boolean(row.storage_path || row.hosted_video_url),
        errorCode: (row.error_code as string | null) ?? null,
        errorStage: (row.error_stage as string | null) ?? null,
        errorMessage,
        errorHint: errorMessage ? getUploadErrorHint(platform, errorMessage) : null,
      };
    })
    .filter((t) => {
      if (opts?.platform && t.platform !== opts.platform) return false;
      if (opts?.status && t.status !== opts.status) return false;
      return true;
    });

  const tasks = hasPostFilter
    ? mappedAndFiltered.slice(from, to + 1)
    : mappedAndFiltered;

  return {
    page: safePage,
    pageSize: safePageSize,
    totalCount: hasPostFilter ? mappedAndFiltered.length : count ?? 0,
    tasks,
  };
}

interface RawBatchDraft {
  id: string;
  batch_id: string | null;
  draft_type: string | null;
  title: string;
  description: string | null;
  tags: string[] | null;
  scheduled_publish_at: string | null;
  created_at: string;
  publish_tasks: Array<{
    id: string;
    social_account_id: string;
    status: string;
    platform_video_id: string | null;
    platform_video_url: string | null;
    storage_path: string | null;
    hosted_video_url: string | null;
    scheduled_publish_at: string | null;
    retry_count: number | null;
    error_message: string | null;
    error_code: string | null;
    error_stage: string | null;
    social_accounts:
      | { id: string; account_name: string; platform: string }
      | Array<{ id: string; account_name: string; platform: string }>
      | null;
  }> | null;
}

/**
 * 6 & 7. Bulk Scheduled Uploads list & detail (shared batch_id + legacy 4m window)
 */
export async function listScheduledBatchesForUser(
  userId: string,
  filter?: "all" | "scheduled" | "live" | "failed",
  onlyBatchId?: string
) {
  const admin = createAdminClient();
  let query = admin
    .from("video_drafts")
    .select(`
      id,
      batch_id,
      draft_type,
      title,
      description,
      tags,
      scheduled_publish_at,
      created_at,
      publish_tasks (
        id,
        social_account_id,
        status,
        platform_video_id,
        platform_video_url,
        storage_path,
        hosted_video_url,
        scheduled_publish_at,
        retry_count,
        error_message,
        error_code,
        error_stage,
        social_accounts ( id, account_name, platform )
      )
    `)
    .eq("user_id", userId)
    .not("scheduled_publish_at", "is", null);

  if (onlyBatchId) {
    query = query.eq("batch_id", onlyBatchId);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(250);

  if (error) throw new Error("Failed to load scheduled batches.");

  const drafts = ((data || []) as RawBatchDraft[]).filter(
    (d) =>
      d.draft_type !== "batch" &&
      Array.isArray(d.publish_tasks) &&
      d.publish_tasks.some((t) => t.status !== "cancelled")
  );

  const explicitBuckets = new Map<string, RawBatchDraft[]>();
  const legacyCandidates: RawBatchDraft[] = [];

  for (const d of drafts) {
    if (d.batch_id) {
      const arr = explicitBuckets.get(d.batch_id) || [];
      arr.push(d);
      explicitBuckets.set(d.batch_id, arr);
    } else {
      legacyCandidates.push(d);
    }
  }

  const nowMs = Date.now();
  const buildGroup = (batchKey: string, isLegacyGrouped: boolean, rows: RawBatchDraft[]) => {
    const items = rows
      .map((d) => {
        const tasks = (d.publish_tasks || [])
          .filter((t) => t.status !== "cancelled")
          .map((task) => {
            const acc = unwrapSingle(task.social_accounts);
            const platform = (acc?.platform as Platform) || "youtube";
            const scheduledAt = task.scheduled_publish_at || d.scheduled_publish_at || null;
            const status = resolveEffectiveTaskStatus({
              status: task.status,
              platform,
              scheduledPublishAt: scheduledAt,
              nowMs,
            });
            const isLive = status === "published";
            const isInFlight =
              task.status === "uploading" || status === "processing" || status === "pending";
            return {
              taskId: task.id,
              socialAccountId: task.social_account_id,
              platform,
              channelName: acc?.account_name || "Connected Channel",
              status,
              scheduledPublishAt: scheduledAt,
              watchUrl: sanitizeSafeHttpUrl(
                task.platform_video_url ||
                  (task.platform_video_id && platform === "youtube"
                    ? `https://youtu.be/${encodeURIComponent(task.platform_video_id)}`
                    : null)
              ),
              isLive,
              isInFlight,
              canEditMetadata:
                platform === "youtube" || platform === "facebook"
                  ? !isLive && !isInFlight && Boolean(task.platform_video_id)
                  : status === "scheduled" ||
                    (status === "failed" && Boolean(task.storage_path || task.hosted_video_url)),
              errorCode: task.error_code,
              errorStage: task.error_stage,
              errorMessage: redactSecretText(task.error_message, 500),
            };
          });

        const hasLive = tasks.some((t) => t.isLive);
        const hasInFlight = tasks.some((t) => t.isInFlight);
        const hasScheduled = tasks.some((t) => t.status === "scheduled");
        const hasFailed = tasks.some((t) => t.status === "failed");
        const itemStatus = tasks.every((t) => t.isLive)
          ? "live"
          : hasInFlight
          ? "processing"
          : hasLive && (hasScheduled || hasFailed)
          ? "partial_live"
          : hasFailed && !hasScheduled
          ? "failed"
          : hasFailed && hasScheduled
          ? "mixed"
          : "scheduled";

        return {
          draftId: d.id,
          title: d.title || "Untitled Video",
          description: d.description || "",
          tags: Array.isArray(d.tags) ? d.tags : [],
          scheduledPublishAt: tasks[0]?.scheduledPublishAt || d.scheduled_publish_at,
          createdAt: d.created_at,
          status: itemStatus,
          isEditable: tasks.some((t) => t.canEditMetadata || t.status === "scheduled"),
          tasks,
        };
      })
      .sort(
        (a, b) =>
          new Date(a.scheduledPublishAt || a.createdAt).getTime() -
          new Date(b.scheduledPublishAt || b.createdAt).getTime()
      );

    const scheduledTaskCount = items.reduce(
      (s, i) => s + i.tasks.filter((t) => t.status === "scheduled").length,
      0
    );
    const liveTaskCount = items.reduce(
      (s, i) => s + i.tasks.filter((t) => t.isLive).length,
      0
    );
    const failedTaskCount = items.reduce(
      (s, i) => s + i.tasks.filter((t) => t.status === "failed").length,
      0
    );
    const inFlightTaskCount = items.reduce(
      (s, i) => s + i.tasks.filter((t) => t.isInFlight).length,
      0
    );

    const createdSorted = rows
      .map((r) => r.created_at)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

    return {
      batchKey,
      isLegacyGrouped,
      title:
        items.length === 1
          ? items[0].title
          : `${items[0].title} (+${items.length - 1} more)`,
      createdAt: createdSorted[0],
      totalVideos: items.length,
      scheduledCount: items.filter((i) => i.tasks.some((t) => t.status === "scheduled"))
        .length,
      liveCount: items.filter((i) => i.status === "live").length,
      partialLiveCount: items.filter((i) => i.status === "partial_live").length,
      failedCount: items.filter((i) => i.tasks.some((t) => t.status === "failed")).length,
      editableCount: items.filter((i) => i.isEditable).length,
      canDelete: liveTaskCount === 0 && scheduledTaskCount > 0 && inFlightTaskCount === 0,
      scheduledTaskCount,
      liveTaskCount,
      failedTaskCount,
      inFlightTaskCount,
      items,
    };
  };

  const groups: ReturnType<typeof buildGroup>[] = [];
  for (const [bid, rows] of explicitBuckets.entries()) {
    groups.push(buildGroup(bid, false, rows));
  }

  legacyCandidates.sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  const sigOf = (d: RawBatchDraft) =>
    Array.from(
      new Set(
        (d.publish_tasks || [])
          .filter((t) => t.status !== "cancelled")
          .map((t) => t.social_account_id)
      )
    )
      .sort()
      .join("|");

  let cluster: RawBatchDraft[] = [];
  let clusterSig = "";
  const flush = () => {
    if (cluster.length >= 2) {
      groups.push(buildGroup(`legacy-${cluster[0].id}`, true, cluster));
    }
    cluster = [];
    clusterSig = "";
  };
  for (const d of legacyCandidates) {
    const s = sigOf(d);
    if (!s) continue;
    if (cluster.length === 0) {
      cluster = [d];
      clusterSig = s;
      continue;
    }
    const prev = cluster[cluster.length - 1];
    const gap = new Date(d.created_at).getTime() - new Date(prev.created_at).getTime();
    if (s === clusterSig && gap >= 0 && gap <= LEGACY_BATCH_MAX_GAP_MS) {
      cluster.push(d);
    } else {
      flush();
      cluster = [d];
      clusterSig = s;
    }
  }
  flush();

  groups.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (!filter || filter === "all") return groups;
  if (filter === "scheduled") {
    return groups.filter(
      (g) => g.editableCount > 0 || g.scheduledCount > 0 || g.inFlightTaskCount > 0
    );
  }
  if (filter === "live") {
    return groups.filter(
      (g) =>
        g.liveCount > 0 &&
        g.scheduledCount === 0 &&
        g.failedCount === 0 &&
        g.partialLiveCount === 0
    );
  }
  return groups.filter((g) => g.failedCount > 0);
}

export async function getScheduledBatchByKeyForUser(
  userId: string,
  batchKey: string
) {
  if (!batchKey || !isValidBatchKey(batchKey)) return null;
  const groups = await listScheduledBatchesForUser(
    userId,
    "all",
    batchKey.startsWith("legacy-") ? undefined : batchKey
  );
  return groups.find((g) => g.batchKey === batchKey) || null;
}

/**
 * 8 & 9. Cross-platform Analytics Summary & Top Videos (quota-guarded)
 */
export async function getAnalyticsSummaryForUser(
  userId: string,
  timeRange: TimeRangeOption = "30d",
  requestedTimeZone?: string,
  opts?: { includeChannelInsights?: boolean }
) {
  const timeZone = sanitizeTimeZone(requestedTimeZone);
  const includeChannelInsights = opts?.includeChannelInsights !== false;

  const rl = await checkRateLimit(RATE_LIMITS.ANALYTICS_READ, `user:${userId}:analytics`);
  if (!rl.allowed) {
    throw new Error(
      `Analytics refresh rate limit reached. Retry in ${rl.retryAfterSeconds}s.`
    );
  }

  const admin = createAdminClient();
  const periodDays =
    timeRange === "7d" ? 7 : timeRange === "30d" ? 30 : timeRange === "90d" ? 90 : 90;

  const [{ data: rawTasks, error }, channelsResp] = await Promise.all([
    admin
      .from("publish_tasks")
      .select(`
        id,
        social_account_id,
        status,
        platform_video_id,
        platform_video_url,
        scheduled_publish_at,
        completed_at,
        created_at,
        social_accounts ( id, account_name, account_avatar_url, platform ),
        video_drafts ( title, thumbnail_url, scheduled_publish_at )
      `)
      .eq("user_id", userId)
      .in("status", ["published", "scheduled"])
      .not("platform_video_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(200),
    includeChannelInsights
      ? admin
          .from("social_accounts")
          .select("id, platform, platform_account_id, account_name, account_avatar_url")
          .eq("user_id", userId)
          .eq("is_active", true)
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (error) throw new Error("Failed to load analytics tasks.");

  const channelWarnings: string[] = [];
  if (channelsResp.error) {
    channelWarnings.push("Could not load active channels for channel-level insights.");
  }

  const channelList = (channelsResp.data || []) as Array<{
    id: string;
    platform: Platform;
    platform_account_id: string;
    account_name: string;
    account_avatar_url: string | null;
  }>;

  const [ytChRes, fbChRes, igChRes] = includeChannelInsights
    ? await Promise.all([
        fetchYouTubeChannelInsights(
          channelList.filter((c) => c.platform === "youtube"),
          periodDays,
          userId
        ),
        fetchFacebookPageInsights(
          channelList.filter((c) => c.platform === "facebook"),
          periodDays,
          userId
        ),
        fetchInstagramAccountInsights(
          channelList.filter((c) => c.platform === "instagram"),
          periodDays,
          userId
        ),
      ])
    : [
        { insights: [], warnings: [] },
        { insights: [], warnings: [] },
        { insights: [], warnings: [] },
      ];

  const channelInsights = [
    ...ytChRes.insights,
    ...fbChRes.insights,
    ...igChRes.insights,
  ];

  const nowMs = Date.now();
  const daysLimit =
    timeRange === "7d" ? 7 : timeRange === "30d" ? 30 : timeRange === "90d" ? 90 : null;
  const cutoffMs = daysLimit ? nowMs - daysLimit * 24 * 3600 * 1000 : 0;

  const liveRows: Array<{
    id: string;
    platform: Platform;
    videoId: string;
    title: string;
    channelName: string;
    channelAvatarUrl: string | null;
    socialAccountId: string;
    publishedAt: string;
    publishedMs: number;
    watchUrl: string | null;
  }> = [];

  for (const row of (rawTasks || []) as Array<Record<string, unknown>>) {
    const vid = typeof row.platform_video_id === "string" ? row.platform_video_id.trim() : "";
    if (!vid) continue;
    const acc = unwrapSingle<{
      account_name: string;
      account_avatar_url: string | null;
      platform: string;
    }>(row.social_accounts as null);
    const draft = unwrapSingle<{
      title: string;
      thumbnail_url: string | null;
      scheduled_publish_at: string | null;
    }>(row.video_drafts as null);
    const platform = (acc?.platform as Platform) || "youtube";
    const schedAt = (row.scheduled_publish_at ||
      draft?.scheduled_publish_at ||
      null) as string | null;
    const effective = resolveEffectiveTaskStatus({
      status: String(row.status),
      platform,
      scheduledPublishAt: schedAt,
      nowMs,
    });
    if (effective !== "published") continue;
    const publishedAt = String(row.completed_at || schedAt || row.created_at);
    const publishedMs = new Date(publishedAt).getTime();
    if (timeRange !== "all" && (Number.isNaN(publishedMs) || publishedMs < cutoffMs)) {
      continue;
    }

    liveRows.push({
      id: String(row.id),
      platform,
      videoId: vid,
      title: draft?.title || "Untitled Video",
      channelName: acc?.account_name || "Connected Channel",
      channelAvatarUrl: sanitizeSafeHttpUrl(acc?.account_avatar_url),
      socialAccountId: String(row.social_account_id),
      publishedAt,
      publishedMs: Number.isNaN(publishedMs) ? nowMs : publishedMs,
      watchUrl: sanitizeSafeHttpUrl(
        (row.platform_video_url as string | null) ||
          (platform === "youtube" ? `https://youtu.be/${encodeURIComponent(vid)}` : null)
      ),
    });
  }

  const bounded = liveRows
    .sort((a, b) => b.publishedMs - a.publishedMs)
    .slice(0, 100);

  if (bounded.length === 0) {
    return {
      timeRange,
      timeZone,
      totalViews: 0,
      totalLikes: 0,
      totalComments: 0,
      totalShares: 0,
      totalReach: null as number | null,
      totalSaved: null as number | null,
      averageEngagementRate: 0,
      topPlatform: null as Platform | null,
      platformShares: [
        { platform: "youtube", views: 0, percentage: 0 },
        { platform: "facebook", views: 0, percentage: 0 },
        { platform: "instagram", views: 0, percentage: 0 },
      ] as PlatformShare[],
      channelInsights,
      dailyTimeline: buildDailyTimeline([], timeRange, timeZone),
      bestReleaseSlots: STARTER_RELEASE_SLOTS,
      slotsDerivedFromData: false,
      topVideos: [] as VideoAnalyticsItem[],
      syncWarnings: Array.from(
        new Set([...ytChRes.warnings, ...fbChRes.warnings, ...igChRes.warnings])
      ),
    };
  }

  const ytItems = bounded
    .filter((t) => t.platform === "youtube")
    .map((t) => ({ videoId: t.videoId, socialAccountId: t.socialAccountId }));
  const fbItems = bounded
    .filter((t) => t.platform === "facebook")
    .map((t) => ({ videoId: t.videoId, socialAccountId: t.socialAccountId }));
  const igItems = bounded
    .filter((t) => t.platform === "instagram")
    .map((t) => ({ mediaId: t.videoId, socialAccountId: t.socialAccountId }));

  const [ytRes, fbRes, igRes] = await Promise.all([
    fetchYouTubeVideoStats(ytItems, userId),
    fetchFacebookVideoStats(fbItems, userId),
    fetchInstagramReelStats(igItems, userId),
  ]);

  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let totalShares = 0;
  let reachSum = 0;
  let hasReach = false;
  let savedSum = 0;
  let hasSaved = false;
  const viewsByPlatform: Record<Platform, number> = {
    youtube: 0,
    facebook: 0,
    instagram: 0,
  };

  const videos: VideoAnalyticsItem[] = bounded.map((t) => {
    const s =
      t.platform === "youtube"
        ? ytRes.stats[t.videoId]
        : t.platform === "facebook"
        ? fbRes.stats[t.videoId]
        : igRes.stats[t.videoId];
    const views = s?.views ?? 0;
    const likes = s?.likes ?? 0;
    const comments = s?.comments ?? 0;
    const shares = s && "shares" in s ? s.shares : 0;
    const reach = s && "reach" in s ? s.reach : null;
    const saved = s && "saved" in s ? s.saved : null;
    const totalInteractions =
      s && "totalInteractions" in s ? s.totalInteractions : null;
    const avgWatchTimeSeconds =
      s && "avgWatchTimeSeconds" in s ? s.avgWatchTimeSeconds : null;
    const durationSeconds =
      s && "durationSeconds" in s ? s.durationSeconds : null;
    const retentionPercent =
      s && "retentionPercent" in s ? s.retentionPercent : null;
    const watchTimeMinutes =
      s && "watchTimeMinutes" in s ? s.watchTimeMinutes : null;

    totalViews += views;
    totalLikes += likes;
    totalComments += comments;
    totalShares += shares;
    if (typeof reach === "number") {
      reachSum += reach;
      hasReach = true;
    }
    if (typeof saved === "number") {
      savedSum += saved;
      hasSaved = true;
    }
    viewsByPlatform[t.platform] += views;

    return {
      id: t.id,
      videoId: t.videoId,
      title: t.title,
      platform: t.platform,
      channelName: t.channelName,
      channelAvatarUrl: t.channelAvatarUrl,
      thumbnailUrl: sanitizeSafeHttpUrl(s?.thumbnailUrl ?? null),
      publishedAt: t.publishedAt,
      views,
      likes,
      comments,
      shares,
      reach,
      saved,
      totalInteractions,
      avgWatchTimeSeconds,
      durationSeconds,
      retentionPercent,
      watchTimeMinutes,
      platformUrl: sanitizeSafeHttpUrl(t.watchUrl || null),
    };
  });

  const totalEng = totalLikes + totalComments + totalShares;
  const averageEngagementRate =
    totalViews > 0 ? parseFloat(((totalEng / totalViews) * 100).toFixed(1)) : 0;

  const topPlatform: Platform = (Object.keys(viewsByPlatform) as Platform[]).reduce(
    (a, b) => (viewsByPlatform[a] >= viewsByPlatform[b] ? a : b)
  );

  const platformShares: PlatformShare[] = (["youtube", "facebook", "instagram"] as Platform[]).map(
    (platform) => ({
      platform,
      views: viewsByPlatform[platform],
      percentage:
        totalViews > 0 ? Math.round((viewsByPlatform[platform] / totalViews) * 100) : 0,
    })
  );

  const { slots, derivedFromData } = computeOptimalReleaseSlots(videos, timeZone);
  const topVideos = [...videos].sort((a, b) => {
    if (b.views !== a.views) return b.views - a.views;
    return b.likes + b.comments + b.shares - (a.likes + a.comments + a.shares);
  });

  return {
    timeRange,
    timeZone,
    totalViews,
    totalLikes,
    totalComments,
    totalShares,
    totalReach: hasReach ? reachSum : null,
    totalSaved: hasSaved ? savedSum : null,
    averageEngagementRate,
    topPlatform: totalViews > 0 ? topPlatform : null,
    platformShares,
    channelInsights,
    dailyTimeline: buildDailyTimeline(videos, timeRange, timeZone),
    bestReleaseSlots: slots,
    slotsDerivedFromData: derivedFromData,
    topVideos,
    syncWarnings: Array.from(
      new Set([
        ...ytRes.warnings,
        ...fbRes.warnings,
        ...igRes.warnings,
        ...ytChRes.warnings,
        ...fbChRes.warnings,
        ...igChRes.warnings,
        ...channelWarnings,
        ...(igRes.missingInsightsPermission
          ? [
              "Instagram Likes & Comments are live, while Reel Views & Shares require instagram_manage_insights (reconnect Instagram in Channels).",
            ]
          : []),
        ...(fbRes.missingInsightsPermission
          ? [
              "Facebook Likes & Comments are live, while deep Page video insights require read_insights (reconnect Facebook in Channels).",
            ]
          : []),
      ])
    ),
  };
}

/**
 * 9b. Live Channel-Level Insights + optional recent channel videos (including
 * videos uploaded directly on YouTube/Instagram/Facebook outside Social-Hub).
 */
export async function getChannelInsightsForUser(
  userId: string,
  opts?: {
    socialAccountId?: string;
    timeRange?: TimeRangeOption;
    includeRecentVideos?: boolean;
    recentLimit?: number;
  }
) {
  const rl = await checkRateLimit(RATE_LIMITS.ANALYTICS_READ, `user:${userId}:analytics`);
  if (!rl.allowed) {
    throw new Error(
      `Analytics refresh rate limit reached. Retry in ${rl.retryAfterSeconds}s.`
    );
  }

  const periodDays =
    opts?.timeRange === "7d"
      ? 7
      : opts?.timeRange === "90d"
      ? 90
      : 30;

  const admin = createAdminClient();
  let query = admin
    .from("social_accounts")
    .select("id, platform, platform_account_id, account_name, account_avatar_url")
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(30);

  if (opts?.socialAccountId) {
    query = query.eq("id", opts.socialAccountId);
  }

  const { data, error } = await query;
  if (error) throw new Error("Failed to load connected channels.");

  const channels = (data || []) as Array<{
    id: string;
    platform: Platform;
    platform_account_id: string;
    account_name: string;
    account_avatar_url: string | null;
  }>;

  if (opts?.socialAccountId && channels.length === 0) {
    throw new Error("Connected channel not found or inactive.");
  }

  const [ytRes, fbRes, igRes] = await Promise.all([
    fetchYouTubeChannelInsights(
      channels.filter((c) => c.platform === "youtube"),
      periodDays,
      userId
    ),
    fetchFacebookPageInsights(
      channels.filter((c) => c.platform === "facebook"),
      periodDays,
      userId
    ),
    fetchInstagramAccountInsights(
      channels.filter((c) => c.platform === "instagram"),
      periodDays,
      userId
    ),
  ]);

  const insights = [...ytRes.insights, ...fbRes.insights, ...igRes.insights];
  const warnings = Array.from(
    new Set([...ytRes.warnings, ...fbRes.warnings, ...igRes.warnings])
  );

  let recentMediaByChannel: Record<string, unknown[]> | undefined;
  if (opts?.includeRecentVideos) {
    const safeLimit = opts.socialAccountId
      ? Math.min(25, Math.max(1, Math.floor(opts?.recentLimit ?? 15)))
      : Math.min(10, Math.max(1, Math.floor(opts?.recentLimit ?? 10)));
    recentMediaByChannel = {};
    const targetChannels = opts.socialAccountId ? channels : channels.slice(0, 3);
    if (!opts.socialAccountId && channels.length > targetChannels.length) {
      warnings.push(
        `Showing recent media for the first ${targetChannels.length} of ${channels.length} channels. Pass socialAccountId to inspect a specific channel (up to 25 videos).`
      );
    }
    await Promise.allSettled(
      targetChannels.map(async (ch) => {
        try {
          if (ch.platform === "youtube") {
            recentMediaByChannel![ch.id] = await fetchYouTubeRecentChannelVideos(
              ch.id,
              ch.platform_account_id,
              safeLimit,
              userId
            );
          } else {
            recentMediaByChannel![ch.id] = await fetchMetaRecentChannelMedia(
              ch.id,
              ch.platform,
              ch.platform_account_id,
              safeLimit,
              userId
            );
          }
        } catch (err) {
          warnings.push(
            `${ch.account_name} recent media: ${
              err instanceof Error ? err.message.slice(0, 140) : "Unavailable"
            }`
          );
        }
      })
    );
  }

  return {
    periodDays,
    count: insights.length,
    channels: insights,
    ...(recentMediaByChannel ? { recentMediaByChannel } : {}),
    warnings,
  };
}

/**
 * 9c. Real YouTube Video Audience Retention Curve (`elapsedVideoTimeRatio` ->
 * `audienceWatchRatio` + `relativeRetentionPerformance`).
 */
export async function getYouTubeVideoRetentionForUser(
  userId: string,
  socialAccountId: string,
  videoId: string,
  days = 90
) {
  const rl = await checkRateLimit(RATE_LIMITS.ANALYTICS_READ, `user:${userId}:analytics`);
  if (!rl.allowed) {
    throw new Error(
      `Analytics refresh rate limit reached. Retry in ${rl.retryAfterSeconds}s.`
    );
  }

  const admin = createAdminClient();
  const { data: acc, error } = await admin
    .from("social_accounts")
    .select("id, platform, is_active")
    .eq("id", socialAccountId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !acc || acc.platform !== "youtube") {
    throw new Error("YouTube channel not found or access denied.");
  }
  if (!acc.is_active) {
    throw new Error("YouTube channel is inactive. Reconnect it in Channels.");
  }

  return fetchYouTubeVideoRetentionCurve(socialAccountId, videoId, days, userId);
}

/**
 * 10. User's Bug Reports & Feature Requests (excludes admin UUID `resolved_by`)
 */
export async function listFeedbackReportsForUser(
  userId: string,
  opts?: {
    reportType?: "bug" | "feature";
    status?: "open" | "investigating" | "planned" | "resolved";
    limit?: number;
  }
) {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 25)));
  const admin = createAdminClient();
  let query = admin
    .from("error_reports")
    .select(SAFE_ERROR_REPORT_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (opts?.reportType) query = query.eq("report_type", opts.reportType);
  if (opts?.status) query = query.eq("status", opts.status);

  const { data, error } = await query;
  if (error) throw new Error("Failed to load feedback reports.");

  return (data || []).map((r) => ({
    id: r.id,
    reportType: r.report_type,
    taskId: r.task_id,
    platform: r.platform,
    channelName: r.channel_name,
    route: r.route,
    errorCode: r.error_code,
    title: r.title,
    errorSummary: redactSecretText(r.error_summary, 2000),
    userNote: redactSecretText(r.user_note, 4000) || "",
    status: r.status,
    adminNote: r.admin_note,
    resolvedAt: r.resolved_at,
    createdAt: r.created_at,
  }));
}

/**
 * 11. Platform Schedule Windows, Tag Budgets & Media Limits
 */
export function getPlatformScheduleRulesPayload() {
  return {
    platforms: PLATFORM_SCHEDULE_RULES,
    youtubeTagLimits: {
      maxWeightedTotalChars: DEFAULT_MAX_YOUTUBE_TOTAL_CHARS,
      maxTagCount: DEFAULT_MAX_TAG_COUNT,
      maxSingleTagChars: DEFAULT_MAX_SINGLE_TAG_CHARS,
      note: "Tags containing spaces count +2 chars (quoted), plus 1 comma separator between tags.",
    },
    instagramLimits: {
      maxCaptionChars: 2200,
      maxSupabaseStorageBytes: SUPABASE_FREE_FILE_LIMIT_BYTES,
      maxSupabaseStorageMb: Math.round(SUPABASE_FREE_FILE_LIMIT_BYTES / (1024 * 1024)),
      largeFileGuidance:
        "Files > 50 MB require a verified public HTTPS Hosted Video URL (Google Drive, Dropbox, or direct MP4 link).",
    },
    batchLimits: {
      maxVideosPerBatch: 15,
      staggerPresets: ["4h", "8h", "12h", "24h", "48h", "weekly"],
    },
  };
}
