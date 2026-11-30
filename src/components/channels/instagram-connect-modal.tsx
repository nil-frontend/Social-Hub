"use client";

import React, { useState } from "react";
import { AlertTriangle, Instagram, Info, X, ArrowRight } from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";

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
        className="w-full max-w-lg bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between">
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
            className="w-7 h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-[13px] text-neutral-700">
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

          <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 text-xs text-neutral-600 flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
            <span>
              <strong>Note:</strong> This is 100% free and takes less than 1 minute.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex items-center justify-end gap-2">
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
