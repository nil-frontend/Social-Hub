import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
import type { McpAuditEventType, McpAuditOutcome } from "@/types/database";

export interface McpAuditEntry {
  userId?: string | null;
  tokenId?: string | null;
  eventType: McpAuditEventType;
  toolName?: string | null;
  targetId?: string | null;
  outcome: McpAuditOutcome;
  details?: Record<string, unknown>;
}

/**
 * Writes a redacted audit record to `public.mcp_audit_logs` via `service_role`.
 * Never throws so audit failures cannot break request handling.
 */
export async function writeMcpAuditLog(entry: McpAuditEntry): Promise<void> {
  try {
    const admin = createAdminClient();
    const safeDetails = entry.details
      ? sanitizeErrorDetails(entry.details) || {}
      : {};

    const { error } = await admin.from("mcp_audit_logs").insert({
      user_id: entry.userId ?? null,
      token_id: entry.tokenId ?? null,
      event_type: entry.eventType,
      tool_name: entry.toolName ? entry.toolName.slice(0, 100) : null,
      target_id: entry.targetId ? entry.targetId.slice(0, 128) : null,
      outcome: entry.outcome,
      details: safeDetails,
    });

    if (error) {
      console.warn("[MCP Audit] Insert failed:", error.message);
    }
  } catch (err) {
    console.warn(
      "[MCP Audit] Failed to persist event:",
      err instanceof Error ? err.message : "unknown"
    );
  }
}
