"use client";

import React, { useEffect, useState, useTransition } from "react";
import toast from "react-hot-toast";
import {
  BookOpen,
  ExternalLink,
  Clock,
  CheckCircle2,
  XCircle,
  Trash2,
  Send,
} from "lucide-react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AppleInput } from "@/components/ui/apple/input";
import { LocalTime } from "@/components/ui/local-time";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { FacebookTesterGuideModal } from "@/components/channels/facebook-connect-modal";
import {
  submitFacebookTesterRequestAction,
  cancelFacebookTesterRequestAction,
} from "@/app/actions/facebook-requests";
import {
  buildSafeFacebookProfileUrl,
  formatFacebookProfileDisplay,
} from "@/lib/meta/facebook-profile";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { FacebookTesterRequest } from "@/types/database";

interface FacebookTesterCardProps {
  initialRequests: FacebookTesterRequest[];
}

export const FacebookTesterCard: React.FC<FacebookTesterCardProps> = ({
  initialRequests,
}) => {
  const [requests, setRequests] = useState<FacebookTesterRequest[]>(initialRequests);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setRequests(initialRequests);
  }, [initialRequests]);

  const [guideState, setGuideState] = useState<{
    open: boolean;
    profileId?: string | null;
    status?: "pending_admin" | "invite_sent" | null;
  }>({ open: false });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      toast.error("Enter your Facebook Profile ID, username, or profile URL.");
      return;
    }

    startTransition(async () => {
      try {
        const res = await submitFacebookTesterRequestAction(trimmed);
        if (!res.success || !res.request) {
          toast.error(res.error || "Failed to submit Facebook Profile ID.");
          return;
        }

        setRequests((prev) => [res.request!, ...prev]);
        setInput("");
        toast.success(
          `${formatFacebookProfileDisplay(res.request.facebook_profile_id)} submitted for tester invite.`
        );
        setGuideState({
          open: true,
          profileId: res.request.facebook_profile_id,
          status: "pending_admin",
        });
      } catch (err) {
        toast.error(formatClientActionError(err, "Failed to submit Facebook Profile ID."));
      }
    });
  };

  const handleCancel = (id: string, profileId: string) => {
    startTransition(async () => {
      try {
        const res = await cancelFacebookTesterRequestAction(id);
        if (!res.success) {
          toast.error(res.error || "Could not cancel request.");
          return;
        }
        setRequests((prev) => prev.filter((r) => r.id !== id));
        toast.success(`Cancelled request for ${formatFacebookProfileDisplay(profileId)}.`);
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not cancel request."));
      }
    });
  };

  const renderStatusBadge = (status: FacebookTesterRequest["status"]) => {
    switch (status) {
      case "pending_admin":
        return (
          <AppleBadge variant="warning" size="sm">
            <Clock className="w-3 h-3" />
            <span>Submitted • Invite Sent Within Hours</span>
          </AppleBadge>
        );
      case "invite_sent":
        return (
          <AppleBadge variant="success" size="sm">
            <CheckCircle2 className="w-3 h-3" />
            <span>Invite Sent • Accept in Facebook</span>
          </AppleBadge>
        );
      case "connected":
        return (
          <AppleBadge variant="success" size="sm">
            <CheckCircle2 className="w-3 h-3" />
            <span>Connected</span>
          </AppleBadge>
        );
      case "rejected":
        return (
          <AppleBadge variant="error" size="sm">
            <XCircle className="w-3 h-3" />
            <span>Declined</span>
          </AppleBadge>
        );
    }
  };

  return (
    <>
      <AppleCard variant="canvas" className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0 mt-0.5">
              <PlatformIcon platform="facebook" variant="brand" className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-neutral-900">
                Facebook Tester Verification Queue
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5 leading-relaxed">
                Before connecting Facebook Pages, submit your personal <strong>Facebook Profile ID</strong>, username, or profile link so our admin can add you as a Meta Tester (usually within a few hours).
              </p>
            </div>
          </div>

          <AppleButton
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => setGuideState({ open: true, status: null })}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>ID &amp; Accept Guide</span>
          </AppleButton>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <AppleInput
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="100001234567890 or https://www.facebook.com/profile.php?id=..."
              disabled={isPending}
              aria-label="Facebook Profile ID, username, or profile link"
            />
          </div>
          <AppleButton
            type="submit"
            size="sm"
            isLoading={isPending}
            loadingText="Submitting..."
            className="shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Submit Profile ID</span>
          </AppleButton>
        </form>

        {requests.length > 0 && (
          <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-[6px] bg-neutral-50/70">
            {requests.map((req) => (
              <div
                key={req.id}
                className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <a
                    href={buildSafeFacebookProfileUrl(req.facebook_profile_id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-neutral-900 hover:underline inline-flex items-center gap-1"
                  >
                    <span>{formatFacebookProfileDisplay(req.facebook_profile_id)}</span>
                    <ExternalLink className="w-3 h-3 text-neutral-400" />
                  </a>
                  {renderStatusBadge(req.status)}
                  <span className="text-[11px] text-neutral-400 tabular-nums">
                    <LocalTime date={req.created_at} format="short" />
                  </span>
                  {req.admin_note && (
                    <span className="text-[11px] text-neutral-600 break-words">
                      — {req.admin_note}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(req.status === "pending_admin" || req.status === "invite_sent") && (
                    <AppleButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setGuideState({
                          open: true,
                          profileId: req.facebook_profile_id,
                          status: req.status as "pending_admin" | "invite_sent",
                        })
                      }
                    >
                      How to Accept
                    </AppleButton>
                  )}
                  {req.status === "pending_admin" && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleCancel(req.id, req.facebook_profile_id)}
                      title="Cancel request"
                      aria-label="Cancel request"
                      className="p-2 sm:p-1.5 rounded-[4px] text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </AppleCard>

      <FacebookTesterGuideModal
        isOpen={guideState.open}
        onClose={() => setGuideState((prev) => ({ ...prev, open: false }))}
        profileId={guideState.profileId}
        status={guideState.status}
      />
    </>
  );
};
