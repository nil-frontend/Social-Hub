import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import {
  mcpErrorResult,
  wrapMcpToolResult,
} from "@/lib/mcp/output";
import {
  getAnalyticsSummaryForUser,
  getChannelInsightsForUser,
  getPlatformScheduleRulesPayload,
  getYouTubeVideoRetentionForUser,
  getScheduledBatchByKeyForUser,
  getYouTubePlaylistsForUser,
  listCalendarDropsForUser,
  listChannelsForUser,
  listDraftsForUser,
  listFeedbackReportsForUser,
  listPublishHistoryForUser,
  listScheduledBatchesForUser,
} from "@/lib/mcp/services/read-services";
import { uuidSchema, youtubeVideoIdSchema } from "@/lib/validation/schemas";

const platformEnum = z.enum(["youtube", "facebook", "instagram"]);
const timeRangeEnum = z.enum(["7d", "30d", "90d", "all"]);

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

async function runReadTool<T extends Record<string, unknown>>(
  ctx: McpAuthContext,
  toolName: string,
  fn: () => Promise<T>,
  opts?: { includesUntrustedData?: boolean; targetId?: string | null }
) {
  const gate = await authorizeMcpToolCall(ctx, toolName, "mcp:read");
  if (!gate.ok) {
    return mcpErrorResult(gate.error);
  }

  try {
    const data = await fn();
    await writeMcpAuditLog({
      userId: ctx.userId,
      tokenId: ctx.tokenId,
      eventType: "tool_call",
      toolName,
      targetId: opts?.targetId ?? null,
      outcome: "ok",
    });
    return wrapMcpToolResult(data, {
      includesUntrustedData: opts?.includesUntrustedData ?? true,
    });
  } catch (err) {
    const safeMsg =
      err instanceof Error && err.message
        ? err.message.slice(0, 240)
        : "Failed to execute read tool.";
    await writeMcpAuditLog({
      userId: ctx.userId,
      tokenId: ctx.tokenId,
      eventType: "tool_error",
      toolName,
      targetId: opts?.targetId ?? null,
      outcome: "error",
      details: { error: safeMsg },
    });
    return mcpErrorResult(safeMsg);
  }
}

/**
 * Registers all 13 scoped read-only MCP tools (`mcp:read`).
 */
export function registerReadTools(server: McpServer, ctx: McpAuthContext): void {
  // 1. list_channels
  server.registerTool(
    "list_channels",
    {
      title: "List Connected Channels",
      description:
        "Lists connected YouTube, Facebook Page, and Instagram Professional channels with active status (never exposes OAuth tokens).",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        platform: platformEnum.optional(),
        activeOnly: z.boolean().optional(),
      }),
    },
    async ({ platform, activeOnly }) =>
      runReadTool(ctx, "list_channels", async () => {
        const channels = await listChannelsForUser(ctx.userId, {
          platform,
          activeOnly,
        });
        return { count: channels.length, channels };
      })
  );

  // 2. get_youtube_playlists
  server.registerTool(
    "get_youtube_playlists",
    {
      title: "Get YouTube Playlists",
      description:
        "Lists playlists (up to 200) for an owned connected YouTube channel ID.",
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
      inputSchema: z.object({
        socialAccountId: uuidSchema,
      }),
    },
    async ({ socialAccountId }) =>
      runReadTool(
        ctx,
        "get_youtube_playlists",
        async () => {
          const playlists = await getYouTubePlaylistsForUser(
            ctx.userId,
            socialAccountId
          );
          return { socialAccountId, count: playlists.length, playlists };
        },
        { targetId: socialAccountId }
      )
  );

  // 3. list_drafts
  server.registerTool(
    "list_drafts",
    {
      title: "List Saved Drafts",
      description:
        "Lists un-dispatched single video drafts and unified batch drafts.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        draftType: z.enum(["single", "batch"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async ({ draftType, limit }) =>
      runReadTool(ctx, "list_drafts", async () => {
        const drafts = await listDraftsForUser(ctx.userId, {
          draftType,
          limit,
        });
        return { count: drafts.length, drafts };
      })
  );

  // 4. list_calendar_drops
  server.registerTool(
    "list_calendar_drops",
    {
      title: "List Calendar Drops",
      description:
        "Lists scheduled, published (live), and failed drops across connected channels with optional date range, platform, and status filters.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        from: z.string().datetime({ offset: true }).optional(),
        to: z.string().datetime({ offset: true }).optional(),
        platform: platformEnum.optional(),
        status: z.enum(["scheduled", "published", "failed"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }),
    },
    async ({ from, to, platform, status, limit }) =>
      runReadTool(ctx, "list_calendar_drops", async () => {
        const drops = await listCalendarDropsForUser(ctx.userId, {
          from,
          to,
          platform,
          status,
          limit,
        });
        return { count: drops.length, drops };
      })
  );

  // 5. list_publish_history
  server.registerTool(
    "list_publish_history",
    {
      title: "List Publish History",
      description:
        "Returns paginated publishing tasks with effective live/scheduled status, watch links, error hints, and Instagram retry eligibility.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        page: z.number().int().min(1).max(1000).optional(),
        pageSize: z.number().int().min(1).max(50).optional(),
        platform: platformEnum.optional(),
        status: z
          .enum([
            "pending",
            "scheduled",
            "processing",
            "published",
            "failed",
            "cancelled",
          ])
          .optional(),
      }),
    },
    async ({ page, pageSize, platform, status }) =>
      runReadTool(ctx, "list_publish_history", async () =>
        listPublishHistoryForUser(ctx.userId, {
          page,
          pageSize,
          platform,
          status,
        })
      )
  );

  // 6. list_scheduled_batches
  server.registerTool(
    "list_scheduled_batches",
    {
      title: "List Bulk Scheduled Batches",
      description:
        "Lists Bulk Scheduled Upload batches with accurate live, partial-live, scheduled, and failed counts plus `canDelete` eligibility.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        filter: z.enum(["all", "scheduled", "live", "failed"]).optional(),
      }),
    },
    async ({ filter }) =>
      runReadTool(ctx, "list_scheduled_batches", async () => {
        const batches = await listScheduledBatchesForUser(ctx.userId, filter);
        return {
          count: batches.length,
          batches: batches.map(({ items: _omit, ...summary }) => {
            void _omit;
            return summary;
          }),
        };
      })
  );

  // 7. get_batch_details
  server.registerTool(
    "get_batch_details",
    {
      title: "Get Bulk Batch Details",
      description:
        "Returns full per-video and per-channel details for a specific Bulk Scheduled batch (`batchKey` UUID or `legacy-<uuid>`).",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        batchKey: z.string().trim().min(8).max(64),
      }),
    },
    async ({ batchKey }) =>
      runReadTool(
        ctx,
        "get_batch_details",
        async () => {
          const batch = await getScheduledBatchByKeyForUser(ctx.userId, batchKey);
          if (!batch) {
            throw new Error("Batch not found or access denied.");
          }
          return { batch };
        },
        { targetId: batchKey }
      )
  );

  // 8. get_analytics_summary
  server.registerTool(
    "get_analytics_summary",
    {
      title: "Get Cross-Platform Analytics Summary",
      description:
        "Returns views, likes, comments, shares, engagement rate, platform shares, daily timeline, and best release slots (shares workspace analytics rate limit).",
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
      inputSchema: z.object({
        timeRange: timeRangeEnum.optional(),
        timeZone: z.string().max(64).optional(),
      }),
    },
    async ({ timeRange, timeZone }) =>
      runReadTool(ctx, "get_analytics_summary", async () => {
        const summary = await getAnalyticsSummaryForUser(
          ctx.userId,
          timeRange || "30d",
          timeZone
        );
        return {
          ...summary,
          topVideos: summary.topVideos.slice(0, 10),
        };
      })
  );

  // 9. get_top_videos
  server.registerTool(
    "get_top_videos",
    {
      title: "Get Top Performing Videos",
      description:
        "Returns the creator's top-performing live videos sorted by views and engagement.",
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
      inputSchema: z.object({
        timeRange: timeRangeEnum.optional(),
        platform: platformEnum.optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async ({ timeRange, platform, limit }) =>
      runReadTool(ctx, "get_top_videos", async () => {
        const summary = await getAnalyticsSummaryForUser(
          ctx.userId,
          timeRange || "30d",
          undefined,
          { includeChannelInsights: false }
        );
        const filtered = platform
          ? summary.topVideos.filter((v) => v.platform === platform)
          : summary.topVideos;
        const capped = filtered.slice(0, limit ?? 15);
        return {
          timeRange: summary.timeRange,
          count: capped.length,
          videos: capped,
          syncWarnings: summary.syncWarnings,
        };
      })
  );

  // 10. list_feedback_reports
  server.registerTool(
    "list_feedback_reports",
    {
      title: "List Bug Reports & Feature Requests",
      description:
        "Lists the authenticated creator's own bug reports, feature requests, triage statuses, and admin replies.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        reportType: z.enum(["bug", "feature"]).optional(),
        status: z
          .enum(["open", "investigating", "planned", "resolved"])
          .optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async ({ reportType, status, limit }) =>
      runReadTool(ctx, "list_feedback_reports", async () => {
        const reports = await listFeedbackReportsForUser(ctx.userId, {
          reportType,
          status,
          limit,
        });
        return { count: reports.length, reports };
      })
  );

  // 11. get_platform_schedule_rules
  server.registerTool(
    "get_platform_schedule_rules",
    {
      title: "Get Platform Schedule & Metadata Rules",
      description:
        "Returns exact live rules for YouTube, Facebook Pages, and Instagram Reels (schedule windows, weighted tag budgets, caption limits, and 50 MB Storage vs Hosted URL guidance).",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({}),
    },
    async () =>
      runReadTool(
        ctx,
        "get_platform_schedule_rules",
        async () => getPlatformScheduleRulesPayload(),
        { includesUntrustedData: false }
      )
  );

  // 12. get_channel_insights
  server.registerTool(
    "get_channel_insights",
    {
      title: "Get Channel-Level Insights & Recent Media",
      description:
        "Returns real channel-level API insights (followers/subs, reach, views, interactions, avg watch/retention where scoped, plus exact API limitations). Set includeRecentVideos=true to also inspect up to 25 recent videos uploaded directly on the platform (even outside Social-Hub).",
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
      inputSchema: z.object({
        socialAccountId: uuidSchema.optional(),
        timeRange: z.enum(["7d", "30d", "90d"]).optional(),
        includeRecentVideos: z.boolean().optional(),
        recentLimit: z.number().int().min(1).max(25).optional(),
      }),
    },
    async ({ socialAccountId, timeRange, includeRecentVideos, recentLimit }) =>
      runReadTool(
        ctx,
        "get_channel_insights",
        async () =>
          getChannelInsightsForUser(ctx.userId, {
            socialAccountId,
            timeRange: timeRange || "30d",
            includeRecentVideos,
            recentLimit,
          }),
        { targetId: socialAccountId ?? null }
      )
  );

  // 13. get_youtube_video_retention
  server.registerTool(
    "get_youtube_video_retention",
    {
      title: "Get YouTube Audience Retention Curve",
      description:
        "Returns the real YouTube Analytics v2 audience retention curve (elapsedVideoTimeRatio -> audienceWatchRatio & relativeRetentionPerformance) plus watch time and avg view duration. Requires yt-analytics.readonly (reconnect YouTube in Channels).",
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
      inputSchema: z.object({
        socialAccountId: uuidSchema,
        videoId: youtubeVideoIdSchema,
        days: z.number().int().min(7).max(365).optional(),
      }),
    },
    async ({ socialAccountId, videoId, days }) =>
      runReadTool(
        ctx,
        "get_youtube_video_retention",
        async () =>
          getYouTubeVideoRetentionForUser(
            ctx.userId,
            socialAccountId,
            videoId,
            days ?? 90
          ),
        { targetId: videoId }
      )
  );
}
