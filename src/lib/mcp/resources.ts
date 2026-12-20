import type { McpServer } from "@modelcontextprotocol/server";
import {
  authorizeMcpToolCall,
  type McpAuthContext,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { UNTRUSTED_DATA_NOTICE } from "@/lib/mcp/output";
import {
  getAnalyticsSummaryForUser,
  getPlatformScheduleRulesPayload,
  listCalendarDropsForUser,
  listChannelsForUser,
} from "@/lib/mcp/services/read-services";

async function readJsonResource(
  ctx: McpAuthContext,
  uri: string,
  loader: () => Promise<Record<string, unknown>>,
  includesUntrustedData = true
) {
  const gate = await authorizeMcpToolCall(ctx, uri, "mcp:read");
  if (!gate.ok) {
    throw new Error(gate.error);
  }

  const payload = await loader();
  const body = includesUntrustedData
    ? { _securityNote: UNTRUSTED_DATA_NOTICE, ...payload }
    : payload;

  await writeMcpAuditLog({
    userId: ctx.userId,
    tokenId: ctx.tokenId,
    eventType: "tool_call",
    toolName: uri,
    outcome: "ok",
  });

  return {
    contents: [
      {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(body, null, 2),
      },
    ],
  };
}

/**
 * Registers 4 `mcp:read`-gated JSON context resources.
 */
export function registerSocialHubResources(
  server: McpServer,
  ctx: McpAuthContext
): void {
  server.registerResource(
    "channels",
    "social-hub://channels",
    {
      title: "Connected Social Channels",
      description: "Live snapshot of connected YouTube, Facebook, and Instagram channels.",
      mimeType: "application/json",
    },
    async () =>
      readJsonResource(ctx, "social-hub://channels", async () => {
        const channels = await listChannelsForUser(ctx.userId);
        return { count: channels.length, channels };
      })
  );

  server.registerResource(
    "schedule-upcoming",
    "social-hub://schedule/upcoming",
    {
      title: "Upcoming 14-Day Schedule",
      description: "Scheduled and failed drops across the next 14 days.",
      mimeType: "application/json",
    },
    async () =>
      readJsonResource(ctx, "social-hub://schedule/upcoming", async () => {
        const now = new Date();
        const in14Days = new Date(now.getTime() + 14 * 24 * 3600 * 1000);
        const drops = await listCalendarDropsForUser(ctx.userId, {
          from: now.toISOString(),
          to: in14Days.toISOString(),
          limit: 100,
        });
        return {
          windowFrom: now.toISOString(),
          windowTo: in14Days.toISOString(),
          count: drops.length,
          drops,
        };
      })
  );

  server.registerResource(
    "analytics-30d",
    "social-hub://analytics/30d",
    {
      title: "30-Day Analytics Summary",
      description: "30-day cross-platform KPIs, platform share, and best release slots.",
      mimeType: "application/json",
    },
    async () =>
      readJsonResource(ctx, "social-hub://analytics/30d", async () => {
        const summary = await getAnalyticsSummaryForUser(ctx.userId, "30d");
        return { ...summary, topVideos: summary.topVideos.slice(0, 10) };
      })
  );

  server.registerResource(
    "platform-rules",
    "social-hub://rules/platforms",
    {
      title: "Platform Schedule & Metadata Rules",
      description: "Exact live scheduling windows, tag budgets, and file size limits.",
      mimeType: "application/json",
    },
    async () =>
      readJsonResource(
        ctx,
        "social-hub://rules/platforms",
        async () => getPlatformScheduleRulesPayload(),
        false
      )
  );
}
