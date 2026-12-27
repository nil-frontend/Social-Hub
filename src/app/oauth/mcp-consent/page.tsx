import { headers } from "next/headers";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireApprovedUser } from "@/lib/security/access-control";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import {
  isValidOAuthClientId,
  isValidPkceChallenge,
  parseRequestedMcpScopes,
  validateOAuthRedirectUri,
} from "@/lib/mcp/oauth";
import { McpConsentClient } from "@/components/oauth/mcp-consent-client";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AlertCircle } from "lucide-react";

export const dynamic = "force-dynamic";

function ErrorView({ message }: { message: string }) {
  return (
    <div className="min-h-screen bg-apple-pearl flex items-center justify-center p-4">
      <AppleCard variant="canvas" className="w-full max-w-md p-6 space-y-4 shadow-apple-soft">
        <div className="flex items-start gap-3 text-rose-700">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-base font-semibold text-apple-ink">
              Invalid Authorization Request
            </h1>
            <p className="text-xs text-apple-ink-muted mt-1">{message}</p>
          </div>
        </div>
        <Link href="/settings">
          <AppleButton size="sm" variant="secondary">
            Return to Settings
          </AppleButton>
        </Link>
      </AppleCard>
    </div>
  );
}

export default async function McpConsentPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return <ErrorView message={auth.error} />;
  }

  if (process.env.MCP_ENABLED === "false") {
    return <ErrorView message="Social-Hub MCP server is temporarily disabled." />;
  }

  const sp = await props.searchParams;
  const duplicateParam = [
    "client_id",
    "redirect_uri",
    "response_type",
    "code_challenge",
    "code_challenge_method",
    "scope",
    "state",
    "resource",
  ].find((k) => Array.isArray(sp[k]));
  if (duplicateParam) {
    return <ErrorView message={`Duplicate OAuth parameter: ${duplicateParam}.`} />;
  }
  const pick = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");

  const clientId = pick("client_id");
  const rawRedirectUri = pick("redirect_uri");
  const responseType = pick("response_type");
  const codeChallenge = pick("code_challenge");
  const codeChallengeMethod = pick("code_challenge_method");
  const rawScope = pick("scope");
  // Never silently truncate opaque OAuth `state` (Google Keymaster HMAC tokens exceed 512 chars).
  const state = typeof sp.state === "string" ? sp.state : "";
  const resource = pick("resource");

  if (state.length > 8192) {
    return <ErrorView message="OAuth state parameter exceeds maximum supported length (8192 characters)." />;
  }
  if (resource.length > 2048) {
    return <ErrorView message="OAuth resource parameter exceeds maximum supported length (2048 characters)." />;
  }

  if (responseType !== "code") {
    return <ErrorView message="Only response_type=code is supported." />;
  }
  if (codeChallengeMethod !== "S256" || !isValidPkceChallenge(codeChallenge)) {
    return <ErrorView message="Valid PKCE S256 code_challenge is required." />;
  }
  if (!isValidOAuthClientId(clientId)) {
    return <ErrorView message="Invalid or unrecognized client_id." />;
  }

  const safeRedirectUri = validateOAuthRedirectUri(rawRedirectUri);
  if (!safeRedirectUri) {
    return <ErrorView message="Invalid redirect_uri." />;
  }

  const expectedResource = `${resolveTrustedRequestOrigin(await headers())}/api/mcp`;
  const normalizedResource = resource.trim().replace(/\/+$/, "");
  if (normalizedResource && normalizedResource !== expectedResource) {
    return <ErrorView message="Requested resource does not match this MCP endpoint." />;
  }

  const admin = createAdminClient();
  const { data: client, error } = await admin
    .from("mcp_oauth_clients")
    .select("client_id, client_name, redirect_uris, expires_at")
    .eq("client_id", clientId)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error || !client) {
    return <ErrorView message="OAuth client is not registered or has expired." />;
  }

  const registeredUris = Array.isArray(client.redirect_uris)
    ? (client.redirect_uris as string[])
    : [];
  if (!registeredUris.includes(safeRedirectUri)) {
    return <ErrorView message="redirect_uri is not registered for this client." />;
  }

  const requestedScopes = parseRequestedMcpScopes(rawScope);
  const callbackOrigin = new URL(safeRedirectUri).origin;

  return (
    <McpConsentClient
      clientId={client.client_id}
      clientName={client.client_name}
      redirectUri={safeRedirectUri}
      callbackOrigin={callbackOrigin}
      codeChallenge={codeChallenge}
      state={state}
      resource={normalizedResource || expectedResource}
      requestedScopes={requestedScopes}
      userEmail={auth.user.email || "creator"}
    />
  );
}
