"use client";

import React, { useActionState, useState } from "react";
import Link from "next/link";
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { completePasswordReset } from "@/app/actions/auth";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleInput } from "@/components/ui/apple/input";
import { BrandIcon } from "@/components/ui/brand-logo";

interface ResetPasswordFormProps {
  userEmail: string;
}

export const ResetPasswordForm: React.FC<ResetPasswordFormProps> = ({ userEmail }) => {
  const [showPasswords, setShowPasswords] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [state, formAction, isPending] = useActionState(completePasswordReset, {
    error: null,
    success: null,
  });

  const mismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  return (
    <div className="w-full max-w-md">
      <div className="text-center mb-8 flex flex-col items-center">
        <BrandIcon size={56} className="mb-4 shadow-sm" />
        <h1 className="text-3xl font-semibold tracking-tight text-apple-ink">
          Set a New Password
        </h1>
        <p className="mt-2 text-[14.5px] text-apple-ink-muted">
          Choose a strong password for{" "}
          <span className="font-medium text-apple-ink">{userEmail || "your account"}</span>
        </p>
      </div>

      <AppleCard variant="canvas" className="p-6 shadow-apple-soft">
        <form action={formAction} className="space-y-4">
          {state?.error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200/60 text-xs text-rose-700 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div className="space-y-1">
                <p>{state.error}</p>
                <Link
                  href="/login?mode=forgot"
                  className="inline-block font-medium underline hover:text-rose-900"
                >
                  Request a new reset link &rarr;
                </Link>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>New Password</span>
              </label>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1 text-[11.5px] text-apple-ink-muted hover:text-apple-ink cursor-pointer"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>
            <AppleInput
              type={showPasswords ? "text" : "password"}
              name="newPassword"
              required
              minLength={6}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              autoComplete="new-password"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Confirm New Password</span>
            </label>
            <AppleInput
              type={showPasswords ? "text" : "password"}
              name="confirmPassword"
              required
              minLength={6}
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
              autoComplete="new-password"
            />
            {mismatch && (
              <p className="text-[11.5px] text-rose-600">
                Passwords do not match yet.
              </p>
            )}
          </div>

          <div className="pt-2">
            <AppleButton
              type="submit"
              className="w-full"
              size="lg"
              isLoading={isPending}
              disabled={mismatch}
            >
              Update Password &amp; Continue
            </AppleButton>
          </div>
        </form>
      </AppleCard>

      <p className="mt-6 text-center text-xs text-apple-ink-muted">
        <Link href="/login" className="hover:text-apple-blue transition-colors">
          &larr; Back to Sign In
        </Link>
      </p>
    </div>
  );
};
