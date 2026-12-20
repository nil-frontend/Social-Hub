import type { McpScope } from "@/types/database";

export const MCP_TOKEN_PREFIX = "sh_mcp_";
export const MCP_SCOPES: readonly McpScope[] = [
  "mcp:read",
  "mcp:ai",
  "mcp:write",
  "mcp:publish",
  "mcp:delete",
] as const;

export const MCP_SCOPE_META: Record<
  McpScope,
  { label: string; description: string; risk: "low" | "medium" | "high" }
> = {
  "mcp:read": {
    label: "Read Workspace",
    description:
      "Read channels, playlists, drafts, calendar drops, batches, history, analytics, rules, and feedback reports.",
    risk: "low",
  },
  "mcp:ai": {
    label: "AI Generation",
    description:
      "Generate video titles, hooks, descriptions, and tags using your Gemini key or fallback quota.",
    risk: "medium",
  },
  "mcp:write": {
    label: "Plan & Drafts",
    description:
      "Create/edit un-dispatched drafts, unified batch plans, and submit bug reports or feature requests.",
    risk: "medium",
  },
  "mcp:publish": {
    label: "Schedule & Edit",
    description:
      "Schedule URL-backed IG/FB drops, edit or reschedule non-live drops, and retry failed IG tasks.",
    risk: "high",
  },
  "mcp:delete": {
    label: "Cancel & Delete",
    description:
      "Cancel unposted scheduled drops and delete non-live scheduled batches (never deletes live videos).",
    risk: "high",
  },
};

export const MCP_ALLOWED_EXPIRY_DAYS = [7, 30, 90, 180, 365] as const;
export type McpExpiryDays = (typeof MCP_ALLOWED_EXPIRY_DAYS)[number];

export const MAX_ACTIVE_MCP_TOKENS_PER_USER = 10;
export const MAX_MCP_BODY_BYTES = 256 * 1024; // 256 KiB

export const MCP_QUERY_SECRET_PARAMS = [
  "token",
  "api_key",
  "apikey",
  "key",
  "authorization",
  "access_token",
] as const;
