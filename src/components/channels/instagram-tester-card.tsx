"use client";

import React, { useEffect, useState, useTransition } from "react";
import toast from "react-hot-toast";
import {
  Instagram,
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
import { InstagramTesterGuideModal } from "@/components/channels/instagram-connect-modal";
import {
  submitInstagramTesterRequestAction,
  cancelInstagramTesterRequestAction,
} from "@/app/actions/instagram-requests";
import { buildSafeInstagramProfileUrl } from "@/lib/meta/instagram-handle";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { InstagramTesterRequest } from "@/types/database";

interface InstagramTesterCardProps {
  initialRequests: InstagramTesterRequest[];
}

export const InstagramTesterCard: React.FC<InstagramTesterCardProps> = ({
  initialRequests,
}) => {
  const [requests, setRequests] = useState<InstagramTesterRequest[]>(initialRequests);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setRequests(initialRequests);
  }, [initialRequests]);
  const [guideState, setGuideState] = useState<{
    open: boolean;
    username?: string | null;
    status?: "pending_admin" | "invite_sent" | null;
  }>({ open: false });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      toast.error("Enter your Instagram @username or profile URL.");
      return;
    }

    startTransition(async () => {
      try {
        const res = await submitInstagramTesterRequestAction(trimmed);
        if (!res.success || !res.request) {
          toast.error(res.error || "Failed to submit Instagram handle.");
          return;
        }

        setRequests((prev) => [res.request!, ...prev]);
        setInput("");
        toast.success(`@${res.request.instagram_username} submitted for tester invite.`);
        setGuideState({
          open: true,
          username: res.request.instagram_username,
          status: "pending_admin",
        });
      } catch (err) {
        toast.error(formatClientActionError(err, "Failed to submit Instagram handle."));
      }
    });
  };

  const handleCancel = (id: string, username: string) => {
    startTransition(async () => {
      try {
        const res = await cancelInstagramTesterRequestAction(id);
        if (!res.success) {
          toast.error(res.error || "Could not cancel request.");
          return;
        }
        setRequests((prev) => prev.filter((r) => r.id !== id));
        toast.success(`Cancelled request for @${username}.`);
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not cancel request."));
      }
    });
  };

  const renderStatusBadge = (status: InstagramTesterRequest["status"]) => {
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
            <span>Invite Sent • Accept in Instagram</span>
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
            <div className="w-8 h-8 rounded-[6px] bg-fuchsia-50 border border-fuchsia-200 text-fuchsia-600 flex items-center justify-center shrink-0 mt-0.5">
              <Instagram className="w-4 h-4" strokeWidth={1.65} />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-neutral-900">
                Instagram Tester Verification Queue
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5 leading-relaxed">
                Before connecting Instagram OAuth, submit your Instagram <strong>@username</strong> or profile link so our admin can send your Meta Tester invite (usually within a few hours).
              </p>
            </div>
          </div>

          <AppleButton
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => setGuideState({ open: true, status: "invite_sent" })}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Accept Guide</span>
          </AppleButton>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <AppleInput
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="@your_instagram or https://instagram.com/your_instagram"
              disabled={isPending}
              aria-label="Instagram username or profile link"
            />
          </div>
          <AppleButton type="submit" size="sm" isLoading={isPending} loadingText="Submitting..." className="shrink-0">
            <Send className="w-3.5 h-3.5" />
            <span>Submit Handle</span>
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
                    href={buildSafeInstagramProfileUrl(req.instagram_username)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-neutral-900 hover:underline inline-flex items-center gap-1"
                  >
                    <span>@{req.instagram_username}</span>
                    <ExternalLink className="w-3 h-3 text-neutral-400" />
                  </a>
                  {renderStatusBadge(req.status)}
                  <span className="text-[11px] text-neutral-400 tabular-nums">
                    <LocalTime date={req.created_at} format="short" />
                  </span>
                  {req.admin_note && (
                    <span className="text-[11px] text-neutral-600">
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
                          username: req.instagram_username,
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
                      onClick={() => handleCancel(req.id, req.instagram_username)}
                      title="Cancel request"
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

      <InstagramTesterGuideModal
        isOpen={guideState.open}
        onClose={() => setGuideState((prev) => ({ ...prev, open: false }))}
        username={guideState.username}
        status={guideState.status}
      />
    </>
  );
};
