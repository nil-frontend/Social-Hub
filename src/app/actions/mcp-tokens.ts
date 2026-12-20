"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
  extractTokenPrefix,
  generateMcpToken,
  hashMcpToken,
} from "@/lib/mcp/tokens";
import {
  MAX_ACTIVE_MCP_TOKENS_PER_USER,
  type McpExpiryDays,
} from "@/lib/mcp/constants";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import {
  createMcpTokenSchema,
  parseBody,
  uuidSchema,
} from "@/lib/validation/schemas";
import type { McpApiToken, McpScope } from "@/types/database";

// Explicitly exclude `token_hash` (also revoked in Postgres column grants).
const SAFE_MCP_TOKEN_COLUMNS =
  "id, user_id, name, token_prefix, scopes, expires_at, last_used_at, revoked_at, created_at, updated_at";

/**
 * Lists safe metadata for the authenticated user's MCP Personal Access Tokens.
 */
export async function listMyMcpTokensAction(): Promise<McpApiToken[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("mcp_api_tokens")
      .select(SAFE_MCP_TOKEN_COLUMNS)
      .eq("user_id", auth.user.id)
      .order("revoked_at", { ascending: true, nullsFirst: true })
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("[MCP Tokens] Failed to list tokens:", error.message);
      return [];
    }

    return (data as McpApiToken[]) || [];
  } catch (err) {
    console.error("[MCP Tokens] Exception listing tokens:", err);
    return [];
  }
}

/**
 * Mints a new scoped MCP Personal Access Token.
 * Plaintext token is returned exactly once — only its SHA-256 hash is persisted.
 */
export async function createMcpTokenAction(input: {
  name: string;
  scopes: McpScope[];
  expiresInDays: McpExpiryDays;
}): Promise<{
  success: boolean;
  token?: McpApiToken;
  plaintextToken?: string;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    if (process.env.MCP_ENABLED === "false") {
      return { success: false, error: "MCP server is temporarily disabled." };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.MCP_TOKEN_MUTATION,
      `user:${user.id}:mcp_create`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Too many token requests. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = parseBody(createMcpTokenSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }
    const { name, scopes, expiresInDays } = parsed.data;

    const admin = createAdminClient();
    const nowIso = new Date().toISOString();

    const { count: activeCount, error: countErr } = await admin
      .from("mcp_api_tokens")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .gt("expires_at", nowIso);

    if (countErr) {
      return { success: false, error: "Unable to verify active token quota." };
    }

    if ((activeCount ?? 0) >= MAX_ACTIVE_MCP_TOKENS_PER_USER) {
      return {
        success: false,
        error: `Maximum of ${MAX_ACTIVE_MCP_TOKENS_PER_USER} active MCP tokens reached. Revoke an unused token first.`,
      };
    }

    const plaintext = generateMcpToken();
    const tokenHash = hashMcpToken(plaintext);
    const tokenPrefix = extractTokenPrefix(plaintext);
    const expiresAt = new Date(
      Date.now() + expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: inserted, error: insertErr } = await admin
      .from("mcp_api_tokens")
      .insert({
        user_id: user.id,
        name,
        token_prefix: tokenPrefix,
        token_hash: tokenHash,
        scopes,
        expires_at: expiresAt,
      })
      .select(SAFE_MCP_TOKEN_COLUMNS)
      .single();

    if (insertErr || !inserted) {
      console.error("[MCP Tokens] Insert failed:", insertErr?.message);
      return { success: false, error: "Could not create MCP token. Please retry." };
    }

    await writeMcpAuditLog({
      userId: user.id,
      tokenId: inserted.id,
      eventType: "token_created",
      targetId: inserted.id,
      outcome: "ok",
      details: {
        token_prefix: tokenPrefix,
        scopes,
        expires_in_days: expiresInDays,
      },
    });

    revalidatePath("/settings");
    return {
      success: true,
      token: inserted as McpApiToken,
      plaintextToken: plaintext,
    };
  } catch (err) {
    console.error("[MCP Tokens] Unexpected exception creating token:", err);
    return { success: false, error: "Failed to create MCP token." };
  }
}

/**
 * Immediately revokes an MCP token owned by the authenticated user.
 */
export async function revokeMcpTokenAction(tokenId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    const parsedId = uuidSchema.safeParse(tokenId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid token ID." };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.MCP_TOKEN_MUTATION,
      `user:${user.id}:mcp_revoke`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before revoking another token.`,
      };
    }

    const admin = createAdminClient();
    const nowIso = new Date().toISOString();

    const { data: updated, error: updateErr } = await admin
      .from("mcp_api_tokens")
      .update({
        revoked_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .select("id, token_prefix")
      .maybeSingle();

    if (updateErr) {
      console.error("[MCP Tokens] Revoke failed:", updateErr.message);
      return { success: false, error: "Failed to revoke MCP token." };
    }

    if (!updated) {
      return { success: false, error: "Token not found or already revoked." };
    }

    await writeMcpAuditLog({
      userId: user.id,
      tokenId: updated.id,
      eventType: "token_revoked",
      targetId: updated.id,
      outcome: "ok",
      details: { token_prefix: updated.token_prefix },
    });

    revalidatePath("/settings");
    return { success: true };
  } catch (err) {
    console.error("[MCP Tokens] Unexpected exception revoking token:", err);
    return { success: false, error: "Failed to revoke MCP token." };
  }
}
