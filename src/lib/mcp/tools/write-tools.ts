import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { mcpErrorResult, wrapMcpToolResult } from "@/lib/mcp/output";
import {
  createBatchDraftForUser,
  createVideoDraftForUser,
  deleteVideoDraftForUser,
  submitFeedbackReportForUser,
  updateVideoDraftForUser,
} from "@/lib/mcp/services/write-services";
import {
  errorReportSubmitSchema,
  uuidSchema,
  youtubePlaylistIdSchema,
} from "@/lib/validation/schemas";

const safeOptionalHttpsUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .optional();

/**
 * Registers the 5 `mcp:write` draft planning and feedback tools.
 */
export function registerWriteTools(
  server: McpServer,
  ctx: McpAuthContext
): void {
  // 1. create_video_draft
  server.registerTool(
    "create_video_draft",
    {
      title: "Create Video Draft",
      description:
        "Creates a single-video planning draft in Social-Hub and returns a handoff URL to open it in the Distribute wizard.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        title: z.string().trim().min(1).max(150),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        categoryId: z.string().regex(/^\d{1,4}$/).optional(),
        privacyStatus: z.enum(["public", "unlisted", "private"]).optional(),
        madeForKids: z.boolean().optional(),
        scheduledPublishAt: z.string().datetime({ offset: true }).nullable().optional(),
        thumbnailUrl: z.string().max(1000).nullable().optional(),
        originalFilename: z.string().max(255).nullable().optional(),
        fileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(ctx, "create_video_draft", "mcp:write");
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const draft = await createVideoDraftForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "create_video_draft",
          targetId: draft.id,
          outcome: "ok",
        });
        return wrapMcpToolResult({ draft });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to create draft.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "create_video_draft",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 2. update_video_draft
  server.registerTool(
    "update_video_draft",
    {
      title: "Update Video Draft",
      description:
        "Updates an un-dispatched video draft owned by this user. Refuses edits if linked tasks are already scheduled, uploading, processing, or published.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({
        draftId: uuidSchema,
        title: z.string().trim().min(1).max(150).optional(),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        categoryId: z.string().regex(/^\d{1,4}$/).optional(),
        privacyStatus: z.enum(["public", "unlisted", "private"]).optional(),
        madeForKids: z.boolean().optional(),
        scheduledPublishAt: z.string().datetime({ offset: true }).nullable().optional(),
        thumbnailUrl: z.string().max(1000).nullable().optional(),
        originalFilename: z.string().max(255).nullable().optional(),
        fileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(ctx, "update_video_draft", "mcp:write");
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const draft = await updateVideoDraftForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "update_video_draft",
          targetId: input.draftId,
          outcome: "ok",
        });
        return wrapMcpToolResult({ draft });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to update draft.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "update_video_draft",
          targetId: input.draftId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 3. delete_video_draft
  server.registerTool(
    "delete_video_draft",
    {
      title: "Delete Un-dispatched Draft",
      description:
        "Deletes an un-dispatched draft owned by this user. Refuses deletion if any active, failed, or published task references it.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({
        draftId: uuidSchema,
      }),
    },
    async ({ draftId }) => {
      const gate = await authorizeMcpToolCall(ctx, "delete_video_draft", "mcp:write");
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const result = await deleteVideoDraftForUser(ctx.userId, draftId);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "delete_video_draft",
          targetId: draftId,
          outcome: "ok",
        });
        return wrapMcpToolResult(result, { includesUntrustedData: false });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to delete draft.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "delete_video_draft",
          targetId: draftId,
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 4. create_batch_draft
  server.registerTool(
    "create_batch_draft",
    {
      title: "Create Unified Batch Plan Draft",
      description:
        "Saves a unified bulk-upload planning session (1–15 videos) as a single batch draft with staggered slots, validated channel IDs, and optional YouTube playlist mapping.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        title: z.string().trim().min(1).max(150),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        categoryId: z.string().regex(/^\d{1,4}$/).optional(),
        privacyStatus: z.enum(["public", "unlisted", "private"]).optional(),
        startDateTime: z.string().max(64),
        intervalPreset: z.enum(["4h", "8h", "12h", "24h", "48h", "weekly"]),
        selectedChannelIds: z.array(uuidSchema).max(50),
        youtubePlaylistByChannel: z
          .record(uuidSchema, youtubePlaylistIdSchema)
          .optional(),
        items: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(150),
              filename: z.string().trim().min(1).max(255),
              fileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
              hook: z.string().max(300).optional(),
              customDescription: z.string().max(5000).optional(),
              customTags: z.array(z.string().max(60)).max(50).optional(),
              hostedVideoUrl: safeOptionalHttpsUrl,
              scheduledAt: z.string().datetime({ offset: true }),
              isCustomTime: z.boolean().optional(),
            })
          )
          .min(1)
          .max(15),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(ctx, "create_batch_draft", "mcp:write");
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const draft = await createBatchDraftForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "create_batch_draft",
          targetId: draft.id,
          outcome: "ok",
          details: { item_count: input.items.length },
        });
        return wrapMcpToolResult({ draft });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to create batch draft.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "create_batch_draft",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 5. submit_feedback_report
  server.registerTool(
    "submit_feedback_report",
    {
      title: "Submit Bug Report or Feature Request",
      description:
        "Submits a bug report or feature request to Social-Hub engineering. Automatically attaches redacted task diagnostics when taskId is supplied.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: errorReportSubmitSchema,
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "submit_feedback_report",
        "mcp:write"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      try {
        const report = await submitFeedbackReportForUser(ctx.userId, input);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "submit_feedback_report",
          targetId: report.id,
          outcome: "ok",
          details: { report_type: input.reportType },
        });
        return wrapMcpToolResult({ report });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to submit report.";
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "submit_feedback_report",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );
}
