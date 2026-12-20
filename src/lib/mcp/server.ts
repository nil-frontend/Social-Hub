import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { mcpErrorResult, wrapMcpToolResult } from "@/lib/mcp/output";
import { registerReadTools } from "@/lib/mcp/tools/read-tools";
import { registerAiAndValidationTools } from "@/lib/mcp/tools/ai-tools";
import { registerWriteTools } from "@/lib/mcp/tools/write-tools";
import { registerPublishAndDeleteTools } from "@/lib/mcp/tools/publish-tools";
import { registerSocialHubResources } from "@/lib/mcp/resources";
import { registerSocialHubPrompts } from "@/lib/mcp/prompts";

/**
 * Builds a stateless per-request Social-Hub MCP Server bound strictly to the
 * authenticated token's `userId` and granted `scopes`.
 */
export function createSocialHubMcpServer(
  ctx: McpAuthContext,
  origin?: string
): McpServer {
  const safeBaseUrl = origin ? origin.replace(/\/+$/, "") : undefined;
  const server = new McpServer({
    name: "social-hub",
    title: "Social-Hub",
    version: "6.0.0",
    description:
      "Multi-channel video distribution, scheduling, AI metadata, and real platform insights for YouTube, Facebook Pages, and Instagram.",
    ...(safeBaseUrl
      ? {
          websiteUrl: safeBaseUrl,
          icons: [
            {
              src: `${safeBaseUrl}/icons/icon-192x192.png`,
              mimeType: "image/png",
              sizes: ["192x192"],
            },
            {
              src: `${safeBaseUrl}/icons/icon-512x512.png`,
              mimeType: "image/png",
              sizes: ["512x512"],
            },
            {
              src: `${safeBaseUrl}/logo.svg`,
              mimeType: "image/svg+xml",
              sizes: ["any"],
            },
          ],
        }
      : {}),
  });

  // Phase 22 verification probe — returns safe non-PII connection metadata only.
  server.registerTool(
    "whoami_connection",
    {
      title: "Verify Social-Hub Connection",
      description:
        "Verifies that this MCP connection is authenticated and returns the token prefix, granted scopes, and expiry timestamp (no email, keys, or secrets).",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({}),
    },
    async () => {
      const gate = await authorizeMcpToolCall(
        ctx,
        "whoami_connection",
        "mcp:read"
      );
      if (!gate.ok) {
        return mcpErrorResult(gate.error);
      }

      const payload = {
        app: "Social-Hub",
        connected: true,
        tokenPrefix: ctx.tokenPrefix,
        scopes: ctx.scopes,
        expiresAt: ctx.expiresAt,
        apiVersion: "v6.0-phase24",
      };

      await writeMcpAuditLog({
        userId: ctx.userId,
        tokenId: ctx.tokenId,
        eventType: "tool_call",
        toolName: "whoami_connection",
        outcome: "ok",
      });

      return wrapMcpToolResult(payload, { includesUntrustedData: false });
    }
  );

  // 13 read-only tools, 4 resources, 3 workflow prompts
  registerReadTools(server, ctx);
  registerSocialHubResources(server, ctx);
  registerSocialHubPrompts(server);

  // 16 tools (1 URL validate + 2 AI + 5 write + 6 publish + 2 guarded delete)
  registerAiAndValidationTools(server, ctx);
  registerWriteTools(server, ctx);
  registerPublishAndDeleteTools(server, ctx);

  return server;
}
