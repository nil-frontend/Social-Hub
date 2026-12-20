"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import {
  generateAuthorizationCode,
  hashOAuthCode,
  isValidOAuthClientId,
  isValidPkceChallenge,
  validateOAuthRedirectUri,
} from "@/lib/mcp/oauth";

const approveConsentSchema = z.object({
  clientId: z.string().trim().min(1),
  redirectUri: z.string().trim().min(1).max(1024),
  codeChallenge: z.string().trim().min(43).max(128),
  // Never truncate opaque OAuth `state` (Google Keymaster HMAC tokens exceed 512 chars).
  state: z.string().max(8192).optional().default(""),
  resource: z.string().max(2048).optional().default(""),
  scopes: z
    .array(z.enum(["mcp:read", "mcp:ai", "mcp:write", "mcp:publish", "mcp:delete"]))
    .min(1, "Select at least one permission scope.")
    .transform((arr) => Array.from(new Set(arr))),
  tokenExpiryDays: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
});

export async function approveMcpOAuthConsentAction(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state?: string;
  resource?: string;
  scopes: string[];
  tokenExpiryDays: 7 | 30 | 90;
}): Promise<{ ok: true; redirectTo: string } | { ok: false; error: string }> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { ok: false, error: auth.error };
    }
    const { user } = auth;

    if (process.env.MCP_ENABLED === "false") {
      return { ok: false, error: "MCP server is temporarily disabled." };
    }

    const rl = await checkRateLimit(
      RATE_LIMITS.MCP_TOKEN_MUTATION,
      `user:${user.id}:oauth_consent`
    );
    if (!rl.allowed) {
      return {
        ok: false,
        error: `Too many requests. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = approveConsentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues.map((i) => i.message).join("; ") || "Invalid consent request.",
      };
    }
    const clean = parsed.data;

    if (!isValidOAuthClientId(clean.clientId) || !isValidPkceChallenge(clean.codeChallenge)) {
      return { ok: false, error: "Invalid OAuth client or PKCE challenge." };
    }

    const safeRedirect = validateOAuthRedirectUri(clean.redirectUri);
    if (!safeRedirect) {
      return { ok: false, error: "Invalid redirect URI." };
    }

    const admin = createAdminClient();
    const { data: client, error: clientErr } = await admin
      .from("mcp_oauth_clients")
      .select("client_id, client_name, redirect_uris, expires_at")
      .eq("client_id", clean.clientId)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (clientErr || !client) {
      return { ok: false, error: "OAuth client is unknown or expired." };
    }

    const registeredUris = Array.isArray(client.redirect_uris)
      ? (client.redirect_uris as string[])
      : [];
    if (!registeredUris.includes(safeRedirect)) {
      return { ok: false, error: "redirect_uri is not registered for this client." };
    }

    const appOrigin = resolveTrustedRequestOrigin(await headers());
    const expectedResource = `${appOrigin}/api/mcp`;
    const normalizedResource = clean.resource.trim().replace(/\/+$/, "");
    if (normalizedResource && normalizedResource !== expectedResource) {
      return { ok: false, error: "Requested resource does not match this Social-Hub MCP endpoint." };
    }

    const rawCode = generateAuthorizationCode();
    const codeHash = hashOAuthCode(rawCode);
    const expiresAtIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const { error: insertErr } = await admin.from("mcp_oauth_codes").insert({
      code_hash: codeHash,
      client_id: client.client_id,
      user_id: user.id,
      redirect_uri: safeRedirect,
      scopes: clean.scopes,
      code_challenge: clean.codeChallenge,
      code_challenge_method: "S256",
      resource: expectedResource,
      token_expiry_days: clean.tokenExpiryDays,
      expires_at: expiresAtIso,
    });

    if (insertErr) {
      return { ok: false, error: "Could not issue authorization code." };
    }

    await writeMcpAuditLog({
      userId: user.id,
      eventType: "token_created",
      toolName: "oauth_consent_approved",
      outcome: "ok",
      details: {
        client_id: client.client_id,
        scopes: clean.scopes,
        expiry_days: clean.tokenExpiryDays,
      },
    });

    const target = new URL(safeRedirect);
    target.searchParams.set("code", rawCode);
    if (clean.state) {
      target.searchParams.set("state", clean.state);
    }

    return { ok: true, redirectTo: target.toString() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to approve consent.",
    };
  }
}
