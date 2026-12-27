"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Info,
  X,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  Clock,
} from "lucide-react";
import Link from "next/link";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { formatFacebookProfileDisplay } from "@/lib/meta/facebook-profile";

interface FacebookPreConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProceed: () => void;
}

export const FacebookPreConnectModal: React.FC<FacebookPreConnectModalProps> = ({
  isOpen,
  onClose,
  onProceed,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-neutral-950/45"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fb-preconnect-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
              <PlatformIcon platform="facebook" variant="brand" className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="fb-preconnect-modal-title"
                className="text-[14.5px] font-semibold text-neutral-900"
              >
                Before Connecting Facebook Pages
              </h3>
              <p className="text-[11.5px] text-neutral-500">
                Tester invite &amp; Page access checklist
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 text-[13px] text-neutral-700 overflow-y-auto flex-1">
          <div className="p-3.5 rounded-[6px] bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={1.65} />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-[13px]">
                You must manage at least one Facebook Page
              </p>
              <p className="text-xs text-amber-900">
                Meta only allows publishing videos to <strong>Facebook Pages</strong> (not personal profiles). Make sure the personal Facebook profile you submit has Page access / admin control.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              How to Find Your Facebook Profile ID or Link
            </h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-neutral-700 leading-relaxed">
              <li>
                Open <strong>Facebook</strong> and go to your <strong>personal profile</strong> (not the Page).
              </li>
              <li>
                Copy your profile URL from the address bar or tap <strong>Menu (&hellip;) &rarr; Copy link to profile</strong>.
              </li>
              <li>
                Examples accepted:{" "}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-neutral-200">
                  100001234567890
                </code>
                ,{" "}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-neutral-200">
                  facebook.com/profile.php?id=100001234567890
                </code>
                , or{" "}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-neutral-200">
                  facebook.com/your.username
                </code>
                .
              </li>
            </ol>
          </div>

          <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2 text-xs text-neutral-600">
            <div className="flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
              <span>
                <strong>Tester Invite Required First:</strong> Submit your Facebook Profile ID on Channels, wait for status{" "}
                <strong>Invite Sent</strong>, then accept the invite under{" "}
                <strong>Facebook Notifications</strong> or{" "}
                <a
                  href="https://developers.facebook.com/requests/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-medium text-neutral-800"
                >
                  developers.facebook.com/requests
                </a>{" "}
                before clicking Continue below.
              </span>
            </div>
            <p className="text-[11.5px] text-neutral-500 pl-5 leading-relaxed">
              <strong>Troubleshooting:</strong> If an error appears during Meta login or the wrong Pages appear, log out on{" "}
              <a
                href="https://www.facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-neutral-800"
              >
                facebook.com
              </a>{" "}
              first, sign back in with the invited Facebook profile, and try again.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <AppleButton type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </AppleButton>
          <AppleButton type="button" variant="primary" size="sm" onClick={onProceed}>
            <span>Continue to Facebook Login</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </AppleButton>
        </div>
      </div>
    </div>
  );
};

export interface FacebookTesterGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  profileId?: string | null;
  status?: "pending_admin" | "invite_sent" | null;
  showGoToChannels?: boolean;
}

/**
 * Reusable modal showing creators how to find their Facebook Profile ID and
 * accept their Meta Tester invite before completing Facebook Page OAuth.
 */
export const FacebookTesterGuideModal: React.FC<FacebookTesterGuideModalProps> = ({
  isOpen,
  onClose,
  profileId,
  status,
  showGoToChannels = false,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayLabel = profileId
    ? formatFacebookProfileDisplay(profileId)
    : "your Facebook profile";

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-neutral-950/45"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fb-tester-guide-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
              <PlatformIcon platform="facebook" variant="brand" className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="fb-tester-guide-modal-title"
                className="text-[14.5px] font-semibold text-neutral-900"
              >
                How to Accept Facebook Tester Request
              </h3>
              <p className="text-[11.5px] text-neutral-500">
                Required once per Facebook profile ({displayLabel})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-3.5 text-[12.5px] text-neutral-700 overflow-y-auto flex-1">
          {status === "invite_sent" ? (
            <div className="p-3.5 rounded-[6px] bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.65} />
              <div className="space-y-0.5 leading-relaxed">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Tester Invite Sent for {displayLabel}</span>
                  <AppleBadge variant="success" size="sm">Ready to Accept</AppleBadge>
                </div>
                <p className="text-xs text-emerald-900">
                  Our team has added your Facebook profile in Meta App Roles. Accept the invite below, then click <strong>Add Facebook</strong> in Channels.
                </p>
              </div>
            </div>
          ) : status === "pending_admin" ? (
            <div className="p-3.5 rounded-[6px] bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={1.65} />
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-semibold">
                  Tester Invite Request Queued for {displayLabel}
                </p>
                <p className="text-xs text-amber-900">
                  Our team manually verifies your Facebook Profile ID and sends the Meta Tester invite within a <strong>few hours</strong>. Once your Dashboard updates to <strong>Invite Sent</strong>, follow the steps below.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-[6px] bg-neutral-50 border border-neutral-200 text-neutral-900 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-neutral-600 shrink-0 mt-0.5" strokeWidth={1.65} />
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-semibold">
                  One-time Meta Tester setup
                </p>
                <p className="text-xs text-neutral-600">
                  Submit your personal Facebook Profile ID below first. After our team sends your tester invite, accept it using these steps and then click <strong>Add Facebook</strong>.
                </p>
              </div>
            </div>
          )}

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              Step 1: Confirm Your Profile ID &amp; Page Admin Access
            </h4>
            <ul className="list-disc list-inside space-y-1 text-xs text-neutral-600 leading-relaxed">
              <li>
                Open your <strong>personal Facebook profile</strong> (Desktop URL bar or Mobile app &rarr; Profile &rarr; <strong>&hellip;</strong> &rarr; Copy link).
              </li>
              <li>
                Numeric IDs appear in links like <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-neutral-200">facebook.com/profile.php?id=100001234567890</code>.
              </li>
              <li>
                Make sure that same Facebook profile manages the <strong>Facebook Page(s)</strong> you want to publish to.
              </li>
            </ul>
          </div>

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              Step 2: Accept the Meta Developer Tester Invite
            </h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-neutral-700 leading-relaxed">
              <li>
                Sign in to <strong>Facebook</strong> with the exact profile you submitted.
              </li>
              <li>
                Open the Meta Developer requests page (or check your Facebook bell notifications).
              </li>
              <li>
                Find the pending <strong>Tester</strong> invitation for <strong>Social-Hub</strong> and click <strong>Confirm / Accept</strong>.
              </li>
              <li>
                If prompted, complete Meta&apos;s quick developer account verification (free, takes under 1 minute).
              </li>
            </ol>
            <div className="pt-1.5">
              <a
                href="https://developers.facebook.com/requests/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-900 underline hover:text-neutral-700"
              >
                <span>Open Meta Developer Requests</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 text-xs text-neutral-600 space-y-1.5">
            <div className="flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 3:</strong> After accepting, return to <strong>Channels</strong>, click <strong>Add Facebook</strong>, and select the Facebook Pages you want to connect.
              </span>
            </div>
            <p className="text-[11.5px] text-neutral-500 pl-5 leading-relaxed">
              <strong>Note:</strong> Meta keeps your global profile ID separate from app-scoped IDs — if your banner stays visible after connecting successfully, our admin will mark it <strong>Connected</strong> (no action needed).
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
          {showGoToChannels && (
            <Link href="/channels" onClick={onClose}>
              <AppleButton type="button" variant="secondary" size="sm">
                <span>Open Channels</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </AppleButton>
            </Link>
          )}
          <AppleButton type="button" variant="primary" size="sm" onClick={onClose}>
            Got It
          </AppleButton>
        </div>
      </div>
    </div>
  );
};

interface FacebookConnectTriggerProps {
  children: React.ReactNode;
  className?: string;
  asButton?: boolean;
}

export const FacebookConnectTrigger: React.FC<FacebookConnectTriggerProps> = ({
  children,
  className,
  asButton = false,
}) => {
  const [open, setOpen] = useState(false);

  const handleProceed = () => {
    setOpen(false);
    window.location.href = "/api/auth/facebook/connect";
  };

  return (
    <>
      {asButton ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={className}
        >
          {children}
        </button>
      ) : (
        <div
          onClick={() => setOpen(true)}
          className={className}
        >
          {children}
        </div>
      )}

      <FacebookPreConnectModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onProceed={handleProceed}
      />
    </>
  );
};
