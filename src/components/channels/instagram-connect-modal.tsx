"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Instagram,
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

interface InstagramPreConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProceed: () => void;
}

export const InstagramPreConnectModal: React.FC<InstagramPreConnectModalProps> = ({
  isOpen,
  onClose,
  onProceed,
}) => {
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
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-fuchsia-50 border border-fuchsia-200 text-fuchsia-600 flex items-center justify-center shrink-0">
              <Instagram className="w-4 h-4" strokeWidth={1.65} />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-neutral-900">
                Before Connecting Instagram
              </h3>
              <p className="text-[11.5px] text-neutral-500">
                Account eligibility requirement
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
                Your Instagram Account must be Professional
              </p>
              <p className="text-xs text-amber-900">
                Personal accounts do not support API publishing. Switching to a free{" "}
                <strong>Creator</strong> or <strong>Business</strong> account takes 30 seconds inside the Instagram mobile app.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              Step 1: Switch Instagram Account to Professional (Creator / Business)
            </h4>
            <p className="text-xs text-neutral-500">
              If your account is currently personal:
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-neutral-700 leading-relaxed">
              <li>Open the <strong>Instagram app</strong> on your phone.</li>
              <li>
                Go to your <strong>Profile</strong> &rarr; tap the <strong>Menu</strong> (three lines in top right) &rarr; <strong>Settings and privacy</strong>.
              </li>
              <li>
                Scroll down and tap <strong>Account type and tools</strong> &rarr; <strong>Switch to professional account</strong>.
              </li>
              <li>
                Select <strong>Creator</strong> (recommended for individuals) or <strong>Business</strong>.
              </li>
              <li>
                Pick a category (e.g., <em>Video Creator</em>) &rarr; tap <strong>Done</strong>.
              </li>
            </ol>
          </div>

          <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2 text-xs text-neutral-600">
            <div className="flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
              <span>
                <strong>Tester Invite Required First:</strong> Submit your Instagram handle on Channels, wait for status{" "}
                <strong>Invite Sent</strong>, then accept under{" "}
                <strong>Settings &amp; privacy &rarr; Website permissions &rarr; Apps and websites &rarr; Tester Invites</strong>{" "}
                before clicking Continue below.
              </span>
            </div>
            <p className="text-[11.5px] text-neutral-500 pl-5 leading-relaxed">
              <strong>Troubleshooting:</strong> If any error appears during Meta login or wrong accounts load, log out of your Facebook account on{" "}
              <a
                href="https://www.facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-neutral-800"
              >
                facebook.com
              </a>{" "}
              first, sign back in with the matching account, and try again.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <AppleButton type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </AppleButton>
          <AppleButton type="button" variant="primary" size="sm" onClick={onProceed}>
            <span>Continue to Instagram Login</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </AppleButton>
        </div>
      </div>
    </div>
  );
};

export interface InstagramTesterGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  username?: string | null;
  status?: "pending_admin" | "invite_sent" | null;
  showGoToChannels?: boolean;
}

/**
 * Reusable modal showing creators how to accept their Instagram Tester invite
 * inside the Instagram app / browser before completing OAuth connection.
 */
export const InstagramTesterGuideModal: React.FC<InstagramTesterGuideModalProps> = ({
  isOpen,
  onClose,
  username,
  status,
  showGoToChannels = false,
}) => {
  if (!isOpen) return null;

  const displayHandle = username ? `@${username.replace(/^@+/, "")}` : "your Instagram account";

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-neutral-950/45"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-fuchsia-50 border border-fuchsia-200 text-fuchsia-600 flex items-center justify-center shrink-0">
              <Instagram className="w-4 h-4" strokeWidth={1.65} />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-neutral-900">
                How to Accept Instagram Tester Request
              </h3>
              <p className="text-[11.5px] text-neutral-500">
                Required once per Instagram account ({displayHandle})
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
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Tester Invite Sent for {displayHandle}</span>
                  <AppleBadge variant="success" size="sm">Ready to Accept</AppleBadge>
                </div>
                <p className="text-xs text-emerald-900">
                  Our team has added your handle in Meta Dashboard. Accept the invite in Instagram below, then click <strong>Add Instagram</strong> in Channels.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-[6px] bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={1.65} />
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-semibold">
                  Tester Invite Request Queued for {displayHandle}
                </p>
                <p className="text-xs text-amber-900">
                  Our team manually verifies your handle and sends the Instagram Tester invite within a <strong>few hours</strong>. Once your Dashboard updates to <strong>Invite Sent</strong>, follow the steps below.
                </p>
              </div>
            </div>
          )}

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              Step 1: Ensure Your Instagram Is a Professional Account
            </h4>
            <p className="text-xs text-neutral-600 leading-relaxed">
              In the Instagram mobile app: <strong>Profile &rarr; Menu (&equiv;) &rarr; Settings and privacy &rarr; Account type and tools &rarr; Switch to professional account</strong> (free Creator or Business).
            </p>
          </div>

          <div className="p-4 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
            <h4 className="text-[13px] font-semibold text-neutral-900">
              Step 2: Accept the Tester Invite in Instagram
            </h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-neutral-700 leading-relaxed">
              <li>
                Open the <strong>Instagram app</strong> on your phone and tap your <strong>Profile</strong>.
              </li>
              <li>
                Tap the top-right <strong>Menu (&equiv;)</strong> &rarr; <strong>Settings and privacy</strong>.
              </li>
              <li>
                Tap <strong>Website permissions</strong> (under <em>Your app and media</em>) &rarr; <strong>Apps and websites</strong>.
              </li>
              <li>
                Switch to the <strong>Tester Invites</strong> tab and tap <strong>Accept</strong> next to <strong>Social-Hub</strong>.
              </li>
            </ol>
            <div className="pt-1.5">
              <a
                href="https://www.instagram.com/accounts/manage_access/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-900 underline hover:text-neutral-700"
              >
                <span>Or open Instagram Apps &amp; Websites in browser</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 text-xs text-neutral-600 space-y-1.5">
            <div className="flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 3:</strong> After tapping Accept, come back to <strong>Channels</strong> and click <strong>Add Instagram</strong> to connect your account. This reminder disappears automatically once connected.
              </span>
            </div>
            <p className="text-[11.5px] text-neutral-500 pl-5 leading-relaxed">
              <strong>If any error happens:</strong> Log out of your Facebook account on{" "}
              <a
                href="https://www.facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-neutral-800"
              >
                facebook.com
              </a>{" "}
              first, then try connecting again.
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

interface InstagramConnectTriggerProps {
  children: React.ReactNode;
  className?: string;
}

export const InstagramConnectTrigger: React.FC<InstagramConnectTriggerProps> = ({
  children,
  className,
}) => {
  const [open, setOpen] = useState(false);

  const handleProceed = () => {
    setOpen(false);
    window.location.href = "/api/auth/instagram/connect";
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={className}
      >
        {children}
      </div>

      <InstagramPreConnectModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onProceed={handleProceed}
      />
    </>
  );
};
