import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { mcpErrorResult, wrapMcpToolResult } from "@/lib/mcp/output";
import { resolveGeminiApiKeyWithSource } from "@/lib/ai/user-api-key";
import {
  formatGeminiErrorForUser,
  generateBatchMetadata,
  generateVideoMetadata,
} from "@/lib/ai/gemini-client";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { validateHostedUrlSchema } from "@/lib/validation/schemas";
import { probeHostedVideoUrl } from "@/lib/storage/probe-hosted-url";

async function resolveMcpGeminiKey(ctx: McpAuthContext) {
  const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${ctx.userId}:ai`);
  if (!rl.allowed) {
    return {
      ok: false as const,
      error: `AI rate limit reached. Retry in ${rl.retryAfterSeconds}s.`,
    };
  }

  const resolved = await resolveGeminiApiKeyWithSource(ctx.userId);
  if (resolved.source === "none" || !resolved.apiKey) {
    return {
      ok: false as const,
      error:
        "No Gemini API key configured. Add your personal Gemini key in Social-Hub Settings.",
    };
  }

  if (resolved.source === "app_env") {
    const daily = await checkRateLimit(
      RATE_LIMITS.AI_SHARED_DAILY,
      `user:${ctx.userId}:ai_daily`
    );
    if (!daily.allowed) {
      return {
        ok: false as const,
        error:
          "Shared daily AI quota reached. Add your own Gemini API key in Social-Hub Settings for unlimited generation.",
      };
    }
  }

  return {
    ok: true as const,
    apiKey: resolved.apiKey,
    keySource: resolved.source,
  };
}

/**
 * Registers `validate_hosted_video_url` (`mcp:read`) and Gemini metadata tools (`mcp:ai`).
 */
export function registerAiAndValidationTools(
  server: McpServer,
  ctx: McpAuthContext
): void {
  // 1. validate_hosted_video_url (mcp:read)
  server.registerTool(
    "validate_hosted_video_url",
    {
      title: "Validate Hosted Video URL",
      description:
        "Runs an SSRF-hardened DNS-pinned probe against a Google Drive, Dropbox, or direct HTTPS MP4 URL to verify it is publicly streamable and <= 1 GB before scheduling.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: validateHostedUrlSchema,
    },
    async ({ url }) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "validate_hosted_video_url",
        "mcp:read"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      const urlRl = await checkRateLimit(
        RATE_LIMITS.URL_VALIDATE,
        `user:${ctx.userId}`
      );
      if (!urlRl.allowed) {
        return mcpErrorResult(
          `URL validation rate limit reached. Retry in ${urlRl.retryAfterSeconds}s.`
        );
      }

      const result = await probeHostedVideoUrl(url);
      await writeMcpAuditLog({
        userId: ctx.userId,
        tokenId: ctx.tokenId,
        eventType: "tool_call",
        toolName: "validate_hosted_video_url",
        outcome: result.valid ? "ok" : "error",
        details: { valid: result.valid },
      });

      return wrapMcpToolResult(result, { includesUntrustedData: false });
    }
  );

  // 2. generate_video_metadata (mcp:ai)
  server.registerTool(
    "generate_video_metadata",
    {
      title: "Generate Video Metadata (Gemini AI)",
      description:
        "Generates multi-platform SEO title, description, hook, tags, and hashtags via Gemini (uses user BYOK key or daily fallback quota).",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        topicOrSummary: z.string().trim().min(1).max(4000),
        rawTitle: z.string().max(200).optional(),
        tone: z.enum(["viral", "educational", "storytelling"]).optional(),
        durationSeconds: z.number().nonnegative().max(86400).optional(),
        targetPlatforms: z
          .array(z.enum(["youtube", "facebook", "instagram"]))
          .max(3)
          .optional(),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "generate_video_metadata",
        "mcp:ai"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      let keySource: "user" | "app_env" | "none" = "none";
      try {
        const keyRes = await resolveMcpGeminiKey(ctx);
        if (!keyRes.ok) return mcpErrorResult(keyRes.error);
        keySource = keyRes.keySource;

        const data = await generateVideoMetadata(input, keyRes.apiKey);
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "generate_video_metadata",
          outcome: "ok",
          details: { key_source: keyRes.keySource },
        });
        return wrapMcpToolResult({ keySource: keyRes.keySource, ...data });
      } catch (err) {
        const msg = formatGeminiErrorForUser(err, keySource).message;
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "generate_video_metadata",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );

  // 3. generate_batch_metadata (mcp:ai)
  server.registerTool(
    "generate_batch_metadata",
    {
      title: "Generate Batch Video Metadata (Gemini AI)",
      description:
        "Polishes titles, hooks, and tags for 1–15 queued videos in a single Gemini batch request.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: z.object({
        topicContext: z.string().trim().min(1).max(2000),
        tone: z.enum(["viral", "educational", "storytelling"]).optional(),
        items: z
          .array(
            z.object({
              id: z.string().min(1).max(128),
              filename: z.string().max(255),
              currentTitle: z.string().max(200),
            })
          )
          .min(1)
          .max(15),
      }),
    },
    async (input) => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "generate_batch_metadata",
        "mcp:ai"
      );
      if (!gate.ok) return mcpErrorResult(gate.error);

      let keySource: "user" | "app_env" | "none" = "none";
      try {
        const keyRes = await resolveMcpGeminiKey(ctx);
        if (!keyRes.ok) return mcpErrorResult(keyRes.error);
        keySource = keyRes.keySource;

        const data = await generateBatchMetadata(
          {
            topicContext: input.topicContext,
            tone: input.tone || "viral",
            items: input.items,
          },
          keyRes.apiKey
        );
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_call",
          toolName: "generate_batch_metadata",
          outcome: "ok",
          details: {
            key_source: keyRes.keySource,
            item_count: input.items.length,
          },
        });
        return wrapMcpToolResult({ keySource: keyRes.keySource, ...data });
      } catch (err) {
        const msg = formatGeminiErrorForUser(err, keySource).message;
        await writeMcpAuditLog({
          userId: ctx.userId,
          tokenId: ctx.tokenId,
          eventType: "tool_error",
          toolName: "generate_batch_metadata",
          outcome: "error",
          details: { error: msg },
        });
        return mcpErrorResult(msg);
      }
    }
  );
}
