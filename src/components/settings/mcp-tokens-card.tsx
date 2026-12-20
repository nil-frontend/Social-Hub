"use client";

import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  Plug,
  KeyRound,
  Copy,
  Check,
  ShieldAlert,
  Loader2,
  Trash2,
  AlertTriangle,
  X,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { LocalTime } from "@/components/ui/local-time";
import {
  createMcpTokenAction,
  revokeMcpTokenAction,
} from "@/app/actions/mcp-tokens";
import {
  MAX_ACTIVE_MCP_TOKENS_PER_USER,
  MCP_ALLOWED_EXPIRY_DAYS,
  MCP_SCOPES,
  MCP_SCOPE_META,
  type McpExpiryDays,
} from "@/lib/mcp/constants";
import type { McpApiToken, McpScope } from "@/types/database";

type ClientTab = "antigravity" | "codex" | "cursor" | "claude_code" | "gemini_cli";

interface McpTokensCardProps {
  initialTokens: McpApiToken[];
}

function getClientSnippet(tab: ClientTab, endpointUrl: string): string {
  const placeholder = "<YOUR_SOCIAL_HUB_MCP_TOKEN>";
  if (tab === "codex") {
    return `# Add to ~/.codex/config.toml (export SOCIAL_HUB_MCP_TOKEN in your shell)
[mcp_servers.social-hub]
url = "${endpointUrl}"
bearer_token_env_var = "SOCIAL_HUB_MCP_TOKEN"`;
  }
  if (tab === "claude_code") {
    return `claude mcp add --transport http social-hub "${endpointUrl}" --header "Authorization: Bearer ${placeholder}"`;
  }
  if (tab === "gemini_cli") {
    return JSON.stringify(
      {
        mcpServers: {
          "social-hub": {
            httpUrl: endpointUrl,
            headers: {
              Authorization: `Bearer ${placeholder}`,
            },
          },
        },
      },
      null,
      2
    );
  }
  return JSON.stringify(
    {
      mcpServers: {
        "social-hub": {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${placeholder}`,
          },
        },
      },
    },
    null,
    2
  );
}

export const McpTokensCard: React.FC<McpTokensCardProps> = ({ initialTokens }) => {
  const [tokens, setTokens] = useState<McpApiToken[]>(initialTokens);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<McpScope[]>(["mcp:read"]);
  const [expiresInDays, setExpiresInDays] = useState<McpExpiryDays>(30);
  const [isCreating, setIsCreating] = useState(false);

  const [newPlaintext, setNewPlaintext] = useState<string | null>(null);
  const [copiedNewToken, setCopiedNewToken] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<McpApiToken | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);

  const [activeClient, setActiveClient] = useState<ClientTab>("antigravity");
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedServerUrl, setCopiedServerUrl] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState("https://social-hub.nilstudio.dpdns.org/api/mcp");
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    setTokens(initialTokens);
  }, [initialTokens]);

  useEffect(() => {
    setNowMs(Date.now());
    if (typeof window !== "undefined" && window.location?.origin) {
      setEndpointUrl(`${window.location.origin}/api/mcp`);
    }
  }, []);

  const activeTokenCount = tokens.filter(
    (t) => !t.revoked_at && (nowMs === 0 || new Date(t.expires_at).getTime() > nowMs)
  ).length;

  const toggleScope = (scope: McpScope) => {
    setSelectedScopes((prev) => {
      if (prev.includes(scope)) {
        if (prev.length === 1) return prev; // require at least one scope
        return prev.filter((s) => s !== scope);
      }
      return [...prev, scope];
    });
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    if (name.trim().length < 2) {
      toast.error("Enter a token label (at least 2 characters).");
      return;
    }

    setIsCreating(true);
    try {
      const res = await createMcpTokenAction({
        name: name.trim(),
        scopes: selectedScopes,
        expiresInDays,
      });

      if (!res.success || !res.token || !res.plaintextToken) {
        toast.error(res.error || "Failed to create MCP token.");
        return;
      }

      setTokens((prev) => [res.token!, ...prev]);
      setNewPlaintext(res.plaintextToken);
      setCopiedNewToken(false);
      setName("");
      setSelectedScopes(["mcp:read"]);
      toast.success("MCP token created. Copy it now — it will not be shown again.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyPlaintext = async () => {
    if (!newPlaintext) return;
    try {
      await navigator.clipboard.writeText(newPlaintext);
      setCopiedNewToken(true);
      toast.success("MCP token copied to clipboard.");
      setTimeout(() => setCopiedNewToken(false), 2000);
    } catch {
      toast.error("Could not copy automatically — select and copy manually.");
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(getClientSnippet(activeClient, endpointUrl));
      setCopiedSnippet(true);
      toast.success("Config snippet copied.");
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      toast.error("Could not copy snippet.");
    }
  };

  const handleCopyServerUrl = async () => {
    try {
      await navigator.clipboard.writeText(endpointUrl);
      setCopiedServerUrl(true);
      toast.success("MCP server URL copied.");
      setTimeout(() => setCopiedServerUrl(false), 2000);
    } catch {
      toast.error("Could not copy URL.");
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || isRevoking) return;
    setIsRevoking(true);
    try {
      const res = await revokeMcpTokenAction(revokeTarget.id);
      if (res.success) {
        const nowIso = new Date().toISOString();
        setTokens((prev) =>
          prev.map((t) =>
            t.id === revokeTarget.id ? { ...t, revoked_at: nowIso } : t
          )
        );
        toast.success(`Revoked "${revokeTarget.name}".`);
        setRevokeTarget(null);
      } else {
        toast.error(res.error || "Failed to revoke token.");
      }
    } finally {
      setIsRevoking(false);
    }
  };

  const snippet = getClientSnippet(activeClient, endpointUrl);

  return (
    <section className="rounded-[6px] bg-white border border-[#e5e7eb] overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#e5e7eb] bg-[#fafafa] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-[4px] bg-white border border-[#e5e7eb] flex items-center justify-center text-[#111827] shrink-0">
            <Plug className="w-3.5 h-3.5" />
          </div>
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#111827]">
              AI &amp; MCP Connections
            </h2>
            <p className="text-[11.5px] text-[#6b7280]">
              Connect Antigravity, Cursor, Claude Code, or Gemini CLI via scoped Personal Access Tokens.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono text-[#6b7280] bg-white border border-[#e5e7eb] px-2 py-0.5 rounded-[4px] tabular-nums">
          {activeTokenCount}/{MAX_ACTIVE_MCP_TOKENS_PER_USER} active
        </span>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* Security Warning */}
        <div className="p-3 rounded-[4px] bg-amber-50 border border-amber-200/90 text-[12px] text-amber-900 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-snug">
            Only SHA-256 hashes are stored — plaintext tokens are shown <strong>once</strong> at creation. Treat tokens like passwords, grant only needed scopes, and revoke unused tokens immediately.
          </p>
        </div>

        {/* One-Time Plaintext Reveal Banner */}
        {newPlaintext && (
          <div className="p-3.5 rounded-[6px] bg-emerald-50 border border-emerald-300 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-[12.5px] font-semibold text-emerald-950">
                  Copy your new MCP token now
                </p>
                <p className="text-[11.5px] text-emerald-800">
                  For your security, this token will never be displayed again after closing this notice.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewPlaintext(null)}
                aria-label="Dismiss token reveal"
                className="p-1 rounded-[4px] text-emerald-700 hover:bg-emerald-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <code className="flex-1 px-3 py-2 rounded-[4px] bg-white border border-emerald-200 font-mono text-[12px] text-[#111827] break-all select-all">
                {newPlaintext}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyPlaintext()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[4px] bg-[#111827] text-white text-[12px] font-semibold hover:bg-[#1f2937] cursor-pointer shrink-0"
              >
                {copiedNewToken ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Token</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Create Token Form */}
        <form onSubmit={(e) => void handleCreateToken(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="block text-[12px] font-medium text-[#374151]">
                Token Label
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="e.g. Cursor Laptop, Claude Code"
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[#374151]">
                Expiration
              </label>
              <select
                value={expiresInDays}
                onChange={(e) =>
                  setExpiresInDays(Number(e.target.value) as McpExpiryDays)
                }
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] outline-none focus:border-[#111827]"
              >
                {MCP_ALLOWED_EXPIRY_DAYS.map((days) => (
                  <option key={days} value={days}>
                    {days === 30
                      ? "30 days (Recommended)"
                      : days === 365
                      ? "1 year (Max)"
                      : `${days} days`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-[12px] font-medium text-[#374151]">
              Permission Scopes (Least Privilege)
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {MCP_SCOPES.map((scope) => {
                const meta = MCP_SCOPE_META[scope];
                const checked = selectedScopes.includes(scope);
                const isDelete = scope === "mcp:delete";
                return (
                  <label
                    key={scope}
                    className={`p-2.5 rounded-[4px] border flex items-start gap-2.5 cursor-pointer transition-colors ${
                      isDelete && checked
                        ? "bg-rose-50 border-rose-300"
                        : checked
                        ? "bg-[#fafafa] border-[#111827]/35"
                        : "bg-white border-[#e5e7eb] hover:border-[#d1d5db]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScope(scope)}
                      className="mt-0.5 rounded border-[#d1d5db] accent-[#111827]"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-[#111827]">
                          {meta.label}
                        </span>
                        <code className="text-[10.5px] font-mono text-[#6b7280]">
                          {scope}
                        </code>
                        {isDelete && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-[3px] bg-rose-100 text-rose-700 text-[9.5px] font-semibold uppercase">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            Sensitive
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6b7280] leading-snug mt-0.5">
                        {meta.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isCreating || activeTokenCount >= MAX_ACTIVE_MCP_TOKENS_PER_USER}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
            >
              {isCreating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              <span>{isCreating ? "Generating..." : "Create MCP Token"}</span>
            </button>
          </div>
        </form>

        {/* Active / Historical Tokens */}
        <div className="pt-4 border-t border-[#e5e7eb] space-y-2.5">
          <h3 className="text-[12.5px] font-semibold text-[#111827]">
            Your MCP Tokens ({tokens.length})
          </h3>

          {tokens.length === 0 ? (
            <p className="text-[12px] text-[#6b7280] py-2">
              No MCP tokens created yet. Generate a token above to connect an AI client.
            </p>
          ) : (
            <div className="divide-y divide-[#f3f4f6] border border-[#e5e7eb] rounded-[4px] overflow-hidden">
              {tokens.map((tok) => {
                const isRevoked = Boolean(tok.revoked_at);
                const isExpired =
                  !isRevoked &&
                  nowMs > 0 &&
                  new Date(tok.expires_at).getTime() <= nowMs;
                return (
                  <div
                    key={tok.id}
                    className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#111827] truncate">
                          {tok.name}
                        </span>
                        <code className="text-[11px] font-mono text-[#6b7280] bg-[#f3f4f6] px-1.5 py-0.5 rounded-[3px]">
                          {tok.token_prefix}…
                        </code>
                        {isRevoked ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[3px] bg-neutral-100 text-neutral-600 border border-neutral-200">
                            Revoked
                          </span>
                        ) : isExpired ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[3px] bg-amber-50 text-amber-700 border border-amber-200">
                            Expired
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[3px] bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        {tok.scopes.map((s) => (
                          <span
                            key={s}
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded-[3px] border ${
                              s === "mcp:delete"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-[#fafafa] text-[#374151] border-[#e5e7eb]"
                            }`}
                          >
                            {s}
                          </span>
                        ))}
                      </div>

                      <p className="text-[11px] text-[#6b7280] tabular-nums">
                        Expires <LocalTime date={tok.expires_at} format="short" /> &bull;{" "}
                        {tok.last_used_at ? (
                          <>
                            Last used <LocalTime date={tok.last_used_at} format="short" />
                          </>
                        ) : (
                          "Never used"
                        )}
                      </p>
                    </div>

                    {!isRevoked && (
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(tok)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[4px] border border-rose-200 bg-white text-[11.5px] font-medium text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 self-start sm:self-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Client Setup Snippets */}
        <div className="pt-4 border-t border-[#e5e7eb] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#111827]">
                Quick Client Configuration
              </h3>
              <p className="text-[11px] text-[#6b7280]">
                Replace <code className="font-mono">&lt;YOUR_SOCIAL_HUB_MCP_TOKEN&gt;</code> with your token (for Codex, export <code className="font-mono">SOCIAL_HUB_MCP_TOKEN</code> in your shell).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#111827] hover:bg-[#fafafa] cursor-pointer"
            >
              {copiedSnippet ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "antigravity", label: "Antigravity" },
                { id: "codex", label: "Codex" },
                { id: "cursor", label: "Cursor" },
                { id: "claude_code", label: "Claude Code" },
                { id: "gemini_cli", label: "Gemini CLI" },
              ] as { id: ClientTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveClient(tab.id)}
                className={`px-2.5 py-1 text-[11.5px] font-medium rounded-[4px] border cursor-pointer transition-colors ${
                  activeClient === tab.id
                    ? "bg-[#111827] text-white border-[#111827]"
                    : "bg-white text-[#6b7280] border-[#e5e7eb] hover:text-[#111827]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <pre className="p-3 rounded-[4px] bg-[#0f172a] text-[#e2e8f0] text-[11.5px] font-mono overflow-x-auto leading-relaxed">
            {snippet}
          </pre>
        </div>

        {/* Custom Connector Apps (OAuth 2.1 + PKCE) */}
        <div className="pt-4 border-t border-[#e5e7eb] space-y-3">
          <div className="space-y-1">
            <h3 className="text-[12.5px] font-semibold text-[#111827]">
              Custom Connectors (Claude.ai, ChatGPT &amp; Gemini)
            </h3>
            <p className="text-[11px] text-[#6b7280]">
              No manual token needed for OAuth 2.1 connectors — paste the Server URL below, choose <strong>OAuth</strong>, and approve scopes on Social-Hub&apos;s consent screen.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <code className="flex-1 px-3 py-2 rounded-[4px] bg-[#fafafa] border border-[#e5e7eb] font-mono text-[11.5px] text-[#111827] break-all">
              {endpointUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyServerUrl()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#111827] hover:bg-[#fafafa] cursor-pointer shrink-0"
            >
              {copiedServerUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied URL</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy URL</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-[4px] border border-[#e5e7eb] bg-[#fafafa] space-y-1">
              <p className="text-[12px] font-semibold text-[#111827]">Claude.ai / Mobile</p>
              <p className="text-[11px] text-[#6b7280] leading-snug">
                <strong>Customize &rarr; Connectors &rarr; + Add &rarr; Add custom connector</strong>. Paste the URL above, choose <strong>OAuth</strong> (Automatic registration / DCR), and confirm callback domain is <code className="font-mono text-[#111827]">claude.ai</code>.
              </p>
            </div>
            <div className="p-3 rounded-[4px] border border-[#e5e7eb] bg-[#fafafa] space-y-1">
              <p className="text-[12px] font-semibold text-[#111827]">ChatGPT</p>
              <p className="text-[11px] text-[#6b7280] leading-snug">
                <strong>chatgpt.com &rarr; Plugins / Workspace settings &rarr; Add custom MCP server</strong>. Paste the URL above, choose <strong>OAuth</strong>, and confirm callback domain is <code className="font-mono text-[#111827]">chatgpt.com</code>.
              </p>
            </div>
            <div className="p-3 rounded-[4px] border border-[#e5e7eb] bg-[#fafafa] space-y-1">
              <p className="text-[12px] font-semibold text-[#111827]">Gemini</p>
              <p className="text-[11px] text-[#6b7280] leading-snug">
                <strong>Customise &rarr; Connectors &rarr; + Custom</strong> on <code className="font-mono text-[#111827]">gemini.google.com</code> (or Gemini Enterprise). Paste the URL above and confirm callback domain <code className="font-mono text-[#111827]">vertexaisearch.cloud.google.com</code> (or use the <strong>Gemini CLI</strong> tab).
              </p>
            </div>
          </div>

          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-[4px] px-3 py-2 leading-snug">
            <strong>Verify before authorizing:</strong> Always check the callback domain shown on the consent screen (not just the client name). Leave <code className="font-mono">mcp:delete</code> unchecked unless you explicitly need it.
          </p>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
        isLoading={isRevoking}
        variant="danger"
        title="Revoke MCP Token?"
        description="Any AI client using this token will immediately lose access on its next request."
        confirmLabel="Revoke Token"
        details={
          revokeTarget
            ? [
                { label: "Label", value: revokeTarget.name },
                { label: "Prefix", value: `${revokeTarget.token_prefix}…` },
              ]
            : []
        }
      />
    </section>
  );
};
