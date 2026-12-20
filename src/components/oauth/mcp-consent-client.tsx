"use client";

import React, { useState } from "react";
import toast from "react-hot-toast";
import { ShieldAlert, ShieldCheck, Check, ExternalLink } from "lucide-react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { MCP_SCOPE_META } from "@/lib/mcp/constants";
import { approveMcpOAuthConsentAction } from "@/app/actions/mcp-oauth";
import type { McpScope } from "@/types/database";

interface McpConsentClientProps {
  clientId: string;
  clientName: string;
  redirectUri: string;
  callbackOrigin: string;
  codeChallenge: string;
  state: string;
  resource: string;
  requestedScopes: McpScope[];
  userEmail: string;
}

export const McpConsentClient: React.FC<McpConsentClientProps> = ({
  clientId,
  clientName,
  redirectUri,
  callbackOrigin,
  codeChallenge,
  state,
  resource,
  requestedScopes,
  userEmail,
}) => {
  // Never pre-check `mcp:delete` even if requested by the client, and never inject unrequested scopes
  const [selectedScopes, setSelectedScopes] = useState<McpScope[]>(() =>
    requestedScopes.filter((s) => s !== "mcp:delete")
  );
  const [expiryDays, setExpiryDays] = useState<7 | 30 | 90>(30);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const toggleScope = (scope: McpScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleApprove = async () => {
    if (selectedScopes.length === 0) {
      toast.error("Select at least one permission scope.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await approveMcpOAuthConsentAction({
        clientId,
        redirectUri,
        codeChallenge,
        state,
        resource,
        scopes: selectedScopes,
        tokenExpiryDays: expiryDays,
      });
      if (!res.ok) {
        toast.error(res.error);
        setIsSubmitting(false);
        return;
      }
      window.location.assign(res.redirectTo);
    } catch {
      toast.error("Network error while approving connection. Please try again.");
      setIsSubmitting(false);
    }
  };

  const handleDeny = () => {
    const target = new URL(redirectUri);
    target.searchParams.set("error", "access_denied");
    if (state) target.searchParams.set("state", state);
    window.location.assign(target.toString());
  };

  const hasDeleteSelected = selectedScopes.includes("mcp:delete");

  return (
    <div className="min-h-screen bg-apple-pearl flex items-center justify-center p-4">
      <AppleCard variant="canvas" className="w-full max-w-lg p-6 sm:p-8 shadow-apple-soft space-y-6">
        <div className="flex items-start gap-3 border-b border-apple-hairline pb-4">
          <div className="w-10 h-10 rounded-xl bg-neutral-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-apple-ink">
              Authorize AI Client Connection
            </h1>
            <p className="text-xs text-apple-ink-muted mt-0.5">
              Signed in as <span className="font-mono text-apple-ink">{userEmail}</span>
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 space-y-1">
          <div className="text-sm font-semibold text-neutral-900 truncate">
            {clientName}
          </div>
          <div className="text-xs text-neutral-600 flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate font-mono">{callbackOrigin}</span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-apple-ink uppercase tracking-wider">
            Requested Permissions
          </div>
          <div className="space-y-2">
            {requestedScopes.map((scope) => {
              const meta = MCP_SCOPE_META[scope];
              const checked = selectedScopes.includes(scope);
              const isHighRisk = meta.risk === "high";
              return (
                <button
                  key={scope}
                  type="button"
                  onClick={() => toggleScope(scope)}
                  className={`w-full text-left p-3 rounded-lg border transition-all flex items-start gap-3 cursor-pointer ${
                    checked
                      ? isHighRisk
                        ? "border-amber-300 bg-amber-50/50"
                        : "border-neutral-900 bg-neutral-50"
                      : "border-neutral-200 bg-white opacity-75 hover:opacity-100"
                  }`}
                >
                  <div
                    className={`mt-0.5 w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 border ${
                      checked
                        ? isHighRisk
                          ? "bg-amber-600 border-amber-600 text-white"
                          : "bg-neutral-900 border-neutral-900 text-white"
                        : "border-neutral-300 bg-white"
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-apple-ink">
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600">
                        {scope}
                      </span>
                      {isHighRisk && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          High trust
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-apple-ink-muted mt-1 leading-relaxed">
                      {meta.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {hasDeleteSelected && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2 text-[11px] text-rose-800">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                You granted <strong>mcp:delete</strong>. The client can request cancellation of unposted drops and non-live batch deletion (still guarded by <code>dryRun</code> and <code>&quot;delete&quot;</code> confirmation).
              </span>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-apple-ink uppercase tracking-wider">
            Connection Expiry
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setExpiryDays(days)}
                className={`py-2 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  expiryDays === days
                    ? "bg-neutral-900 text-white border-neutral-900"
                    : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                }`}
              >
                {days} days
              </button>
            ))}
          </div>
          <p className="text-[11px] text-apple-ink-muted">
            You can revoke this connection at any time in <strong>Settings &rarr; AI &amp; MCP Connections</strong>.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-apple-hairline">
          <AppleButton
            type="button"
            variant="secondary"
            onClick={handleDeny}
            disabled={isSubmitting}
          >
            Deny
          </AppleButton>
          <AppleButton
            type="button"
            onClick={() => void handleApprove()}
            isLoading={isSubmitting}
            loadingText="Authorizing..."
            disabled={selectedScopes.length === 0}
          >
            Authorize Connection
          </AppleButton>
        </div>
      </AppleCard>
    </div>
  );
};
