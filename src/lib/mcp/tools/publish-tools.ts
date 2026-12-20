import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { mcpErrorResult, wrapMcpToolResult } from "@/lib/mcp/output";
import {
  cancelScheduledDropForUser,
  deleteScheduledBatchForUser,
  rescheduleBatchTimelineForUser,
  rescheduleDropForUser,
  retryFailedInstagramTaskForUser,
  scheduleFacebookFromUrlForUser,
  scheduleInstagramFromUrlForUser,
  updateScheduledMetadataForUser,
} from "@/lib/mcp/services/publish-services";
import { uuidSchema } from "@/lib/validation/schemas";

const batchKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .describe("Batch UUID or 'legacy-<uuid>' identifier.");

/**
 * Registers 6 `mcp:publish` tools and 2 `mcp:delete` tools (guarded with `dryRun: true` default).
 */
export function registerPublishAndDeleteTools(
  server: McpServer,
  ctx: McpAuthContext
): void {
  // 1. schedule_instagram_from_url (mcp:publish)
  server.registerTool(
    "schedule_instagram_from_url",
    {
      title: "Schedule Instagram Reel from Hosted URL",
      description:
        "SSRF-validates a public Hosted Video URL (Dropbox/Drive/CDN MP4 <= 1 GB) and queues an Instagram Reel scheduled >= 5 minutes ahead.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        socialAccountId: uuidSchema,
        hostedVideoUrl: z.string().trim().max(2048).url(),
        title: z.string().trim().min(1).max(150),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        captionOverride: z.string().max(2200).optional(),
        scheduledPublishAt: z.string().datetime({ offset: true }),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "schedule_instagram_from_url",
        "mcp:publish"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await scheduleInstagramFromUrlForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "schedule_instagram_from_url",
          targetId: result.taskId,
          outcome: "ok",
          details: { platform: "instagram" },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to schedule Instagram Reel.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "schedule_instagram_from_url",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 2. schedule_facebook_from_url (mcp:publish)
  server.registerTool(
    "schedule_facebook_from_url",
    {
      title: "Schedule Facebook Page Video from Hosted URL",
      description:
        "SSRF-validates a public Hosted Video URL and natively schedules a Facebook Page video via Meta Graph API (strictly 10 min – 30 days ahead).",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        socialAccountId: uuidSchema,
        hostedVideoUrl: z.string().trim().max(2048).url(),
        title: z.string().trim().min(1).max(150),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        scheduledPublishAt: z.string().datetime({ offset: true }),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "schedule_facebook_from_url",
        "mcp:publish"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await scheduleFacebookFromUrlForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "schedule_facebook_from_url",
          targetId: result.taskId || result.videoId || null,
          outcome: "ok",
          details: { platform: "facebook" },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to schedule Facebook video.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "schedule_facebook_from_url",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 3. update_scheduled_metadata (mcp:publish)
  server.registerTool(
    "update_scheduled_metadata",
    {
      title: "Update Scheduled Video Metadata",
      description:
        "Updates title, description, tags, and category on a scheduled, not-yet-live video across YouTube, Facebook, and queued Instagram tasks. Never mutates live or in-flight videos.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: z.object({
        draftId: uuidSchema,
        title: z.string().trim().min(1).max(150),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        categoryId: z.string().regex(/^\d{1,4}$/).optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "update_scheduled_metadata",
        "mcp:publish"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await updateScheduledMetadataForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "update_scheduled_metadata",
          targetId: input.draftId,
          outcome: "ok",
          details: { updated_count: result.updatedChannels.length },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to update scheduled metadata.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "update_scheduled_metadata",
          targetId: input.draftId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 4. reschedule_drop (mcp:publish)
  server.registerTool(
    "reschedule_drop",
    {
      title: "Reschedule Single Drop",
      description:
        "Moves a scheduled video drop (or one specific channel task) to a new future timestamp across YouTube, Facebook (10m–30d), and Instagram queue.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: z.object({
        draftId: uuidSchema,
        newScheduledPublishAt: z.string().datetime({ offset: true }),
        taskId: uuidSchema.optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(ctx, "reschedule_drop", "mcp:publish");
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await rescheduleDropForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "reschedule_drop",
          targetId: input.taskId || input.draftId,
          outcome: "ok",
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to reschedule drop.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "reschedule_drop",
          targetId: input.taskId || input.draftId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 5. reschedule_batch_timeline (mcp:publish, dryRun defaults to true!)
  server.registerTool(
    "reschedule_batch_timeline",
    {
      title: "Reschedule Bulk Batch Timeline",
      description:
        "Shifts all non-live, non-in-flight videos in a bulk scheduled batch to a new staggered interval or explicit slots. Defaults to dryRun: true to preview slots before mutating.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: z.object({
        batchKey: batchKeySchema,
        startDateTime: z.string().datetime({ offset: true }).optional(),
        intervalPreset: z
          .enum(["4h", "8h", "12h", "24h", "48h", "weekly"])
          .optional(),
        explicitItems: z
          .array(
            z.object({
              draftId: uuidSchema,
              scheduledPublishAt: z.string().datetime({ offset: true }),
            })
          )
          .min(1)
          .max(25)
          .optional(),
        dryRun: z.boolean().optional().default(true),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "reschedule_batch_timeline",
        "mcp:publish"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await rescheduleBatchTimelineForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "reschedule_batch_timeline",
          targetId: input.batchKey,
          outcome: "ok",
          details: { dry_run: result.dryRun },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to reschedule batch timeline.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "reschedule_batch_timeline",
          targetId: input.batchKey,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 6. retry_failed_instagram_task (mcp:publish)
  server.registerTool(
    "retry_failed_instagram_task",
    {
      title: "Retry Failed Instagram Task",
      description:
        "Re-queues a failed Instagram Reel task if it has fewer than 10 retries, an active account, and a valid storage backup or public Hosted URL.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        taskId: uuidSchema,
      }),
    },
    async ({ taskId }) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "retry_failed_instagram_task",
        "mcp:publish"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await retryFailedInstagramTaskForUser(ctx.userId, taskId);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "retry_failed_instagram_task",
          targetId: taskId,
          outcome: "ok",
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to retry Instagram task.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "retry_failed_instagram_task",
          targetId: taskId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 7. cancel_scheduled_drop (mcp:delete, dryRun defaults to true!)
  server.registerTool(
    "cancel_scheduled_drop",
    {
      title: "Cancel Scheduled Drop (Guarded)",
      description:
        "Cancels unposted scheduled drops (and deletes future-scheduled YT/FB videos remotely + cleans Storage). Never deletes already-live videos. Defaults to dryRun: true.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: z.object({
        draftId: uuidSchema,
        taskId: uuidSchema.optional(),
        dryRun: z.boolean().optional().default(true),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "cancel_scheduled_drop",
        "mcp:delete"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await cancelScheduledDropForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "cancel_scheduled_drop",
          targetId: input.taskId || input.draftId,
          outcome: "ok",
          details: { dry_run: result.dryRun },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to cancel scheduled drop.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "cancel_scheduled_drop",
          targetId: input.taskId || input.draftId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 8. delete_scheduled_batch (mcp:delete, dryRun defaults to true + confirmText: "delete")
  server.registerTool(
    "delete_scheduled_batch",
    {
      title: "Delete Non-Live Scheduled Batch (Guarded)",
      description:
        'Deletes a non-live scheduled bulk batch (blocks live/in-flight batches) and preserves Publish History titles. Defaults to dryRun: true. When dryRun is false, confirmText must equal "delete".',
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        batchKey: batchKeySchema,
        dryRun: z.boolean().optional().default(true),
        confirmText: z.string().max(32).optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "delete_scheduled_batch",
        "mcp:delete"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await deleteScheduledBatchForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "delete_scheduled_batch",
          targetId: input.batchKey,
          outcome: "ok",
          details: { dry_run: result.dryRun },
        });
        return wrapMcpToolResult(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to delete scheduled batch.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "delete_scheduled_batch",
          targetId: input.batchKey,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );
}
