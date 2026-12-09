"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import {
  User,
  Lock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  HelpCircle,
  Mail,
  Trash2,
  ShieldCheck,
  Loader2,
  AlertTriangle,
  X,
} from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { InstallAppButton } from "@/components/providers/pwa-provider";
import { GeminiGuideModal } from "@/components/settings/gemini-guide-modal";
import { matchesConfirmationEmail } from "@/lib/validation/schemas";
import {
  updateDisplayNameAction,
  updatePasswordAction,
  sendPasswordResetEmailAction,
  saveAndVerifyGeminiKeyAction,
  removeGeminiKeyAction,
  deleteOwnAccountAction,
  type UserSettingsData,
} from "@/app/actions/settings";

interface SettingsClientProps {
  initialData: UserSettingsData;
}

export const SettingsClient: React.FC<SettingsClientProps> = ({ initialData }) => {
  const router = useRouter();

  // Profile State
  const [displayName, setDisplayName] = useState(initialData.displayName);
  const [isSavingName, setIsSavingName] = useState(false);

  // Password State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);

  // AI Configuration State
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiKeyHint, setGeminiKeyHint] = useState<string | null>(initialData.geminiKeyHint);
  const [geminiKeyUpdatedAt, setGeminiKeyUpdatedAt] = useState<string | null>(
    initialData.geminiKeyUpdatedAt
  );
  const [verifiedModel, setVerifiedModel] = useState<string | null>(null);
  const [isVerifyingKey, setIsVerifyingKey] = useState(false);
  const [isRemovingKey, setIsRemovingKey] = useState(false);
  const [isRemoveConfirmOpen, setIsRemoveConfirmOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  // Account Deletion State (Danger Zone)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteEmailConfirm, setDeleteEmailConfirm] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      toast.error("Display name cannot be empty.");
      return;
    }

    setIsSavingName(true);
    const res = await updateDisplayNameAction(displayName);
    setIsSavingName(false);

    if (res.success) {
      if (res.displayName) setDisplayName(res.displayName);
      toast.success("Display name updated.");
      router.refresh();
    } else {
      toast.error(res.error || "Failed to update display name.");
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error("New password and confirmation do not match.");
      return;
    }

    setIsUpdatingPassword(true);
    const res = await updatePasswordAction({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    setIsUpdatingPassword(false);

    if (res.success) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully.");
    } else {
      toast.error(res.error || "Failed to update password.");
    }
  };

  const handleSendResetEmail = async () => {
    setIsSendingResetEmail(true);
    const res = await sendPasswordResetEmailAction();
    setIsSendingResetEmail(false);

    if (res.success) {
      toast.success(`Password reset link sent to ${initialData.email}`);
    } else {
      toast.error(res.error || "Failed to send reset email.");
    }
  };

  const handleVerifyAndSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!geminiKeyInput.trim()) {
      toast.error("Paste your Gemini API key first.");
      return;
    }

    setIsVerifyingKey(true);
    const res = await saveAndVerifyGeminiKeyAction(geminiKeyInput);
    setIsVerifyingKey(false);

    if (res.success) {
      setGeminiKeyInput("");
      setGeminiKeyHint(res.hint || "••••••••");
      setGeminiKeyUpdatedAt(res.updatedAt || new Date().toISOString());
      setVerifiedModel(res.model || "gemini-4-hydrogen");
      toast.success(
        `Gemini API key verified${res.model ? ` (${res.model})` : ""} and saved.`
      );
      router.refresh();
    } else {
      toast.error(res.error || "Gemini API key verification failed.");
    }
  };

  const handleRemoveKey = async () => {
    setIsRemovingKey(true);
    const res = await removeGeminiKeyAction();
    setIsRemovingKey(false);
    setIsRemoveConfirmOpen(false);

    if (res.success) {
      setGeminiKeyHint(null);
      setGeminiKeyUpdatedAt(null);
      setVerifiedModel(null);
      toast.success("Personal Gemini API key removed.");
      router.refresh();
    } else {
      toast.error(res.error || "Failed to remove API key.");
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* 1. Profile Settings */}
      <section className="rounded-[6px] bg-white border border-[#e5e7eb] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center text-[#111827]">
              <User className="w-3.5 h-3.5" />
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#111827]">Profile Details</h2>
              <p className="text-[12px] text-[#6b7280]">
                Update how your name appears across the workspace.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {initialData.hasGoogleIdentity && (
              <span className="px-2 py-0.5 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[11px] font-medium text-[#374151]">
                Google
              </span>
            )}
            {initialData.hasEmailIdentity && (
              <span className="px-2 py-0.5 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[11px] font-medium text-[#374151]">
                Email
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveName} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-[#111827]">Email Address</label>
              <input
                type="email"
                value={initialData.email}
                disabled
                className="w-full bg-[#f9fafb] border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#6b7280] font-mono cursor-not-allowed"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-[#111827]">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                minLength={2}
                maxLength={80}
                placeholder="Your name"
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] outline-none focus:border-[#111827]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingName || displayName.trim() === initialData.displayName}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
            >
              {isSavingName && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSavingName ? "Saving..." : "Save Name"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 2. Password & Security */}
      <section className="rounded-[6px] bg-white border border-[#e5e7eb] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center text-[#111827]">
              <Lock className="w-3.5 h-3.5" />
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#111827]">
                Password & Authentication
              </h2>
              <p className="text-[12px] text-[#6b7280]">
                Change your password directly or trigger an email reset link.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSendResetEmail}
            disabled={isSendingResetEmail}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12px] font-medium text-[#111827] hover:bg-[#f3f4f6] disabled:opacity-50 cursor-pointer"
          >
            {isSendingResetEmail ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Mail className="w-3.5 h-3.5 text-[#6b7280]" />
            )}
            <span>{isSendingResetEmail ? "Sending..." : "Send Reset Email"}</span>
          </button>
        </div>

        <form onSubmit={handleUpdatePassword} className="p-5 space-y-4">
          {!initialData.hasEmailIdentity && (
            <div className="p-3 rounded-[4px] bg-[#f9fafb] border border-[#e5e7eb] text-[12px] text-[#4b5563]">
              Your account currently uses Google Sign-In. Setting a password below also lets you
              sign in using your email address and password.
            </div>
          )}

          {initialData.hasEmailIdentity && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-medium text-[#111827]">
                  Current Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[#6b7280] hover:text-[#111827] cursor-pointer"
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
              <input
                type={showPasswords ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] outline-none focus:border-[#111827]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-medium text-[#111827]">New Password</label>
                {!initialData.hasEmailIdentity && (
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11.5px] text-[#6b7280] hover:text-[#111827] cursor-pointer"
                  >
                    {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showPasswords ? "Hide" : "Show"}</span>
                  </button>
                )}
              </div>
              <input
                type={showPasswords ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={6}
                placeholder="Minimum 6 characters"
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] outline-none focus:border-[#111827]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-[#111827]">
                Confirm New Password
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                placeholder="Re-enter new password"
                className="w-full bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] text-[#111827] outline-none focus:border-[#111827]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isUpdatingPassword || !newPassword || !confirmPassword}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
            >
              {isUpdatingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isUpdatingPassword ? "Updating..." : "Update Password"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 3. Gemini AI API Key Configuration */}
      <section className="rounded-[6px] bg-white border border-[#e5e7eb] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center text-[#111827]">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#111827]">
                AI Configuration (Google Gemini)
              </h2>
              <p className="text-[12px] text-[#6b7280]">
                Powers single-video metadata generation and Batch AI Polish.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsGuideOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12px] font-medium text-[#111827] hover:bg-[#f3f4f6] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#4b5563]" />
            <span>How to get API key</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Current Status Banner */}
          {geminiKeyHint ? (
            <div className="p-3.5 rounded-[6px] bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[12.5px] font-semibold text-emerald-950 flex flex-wrap items-center gap-2">
                    <span>Personal Gemini API Key Connected</span>
                    <code className="px-1.5 py-0.5 rounded-[4px] bg-white border border-emerald-200 text-[11px] font-mono text-emerald-800">
                      {geminiKeyHint}
                    </code>
                  </p>
                  <p className="text-[11.5px] text-emerald-800 mt-0.5 tabular-nums">
                    Encrypted with AES-256-GCM
                    {verifiedModel ? ` • Verified on ${verifiedModel}` : ""}
                    {geminiKeyUpdatedAt
                      ? ` • Saved ${new Date(geminiKeyUpdatedAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}`
                      : ""}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsRemoveConfirmOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-rose-200 bg-white text-rose-600 text-[12px] font-medium hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Key</span>
              </button>
            </div>
          ) : (
            <div className="p-3.5 rounded-[6px] bg-[#f9fafb] border border-[#e5e7eb] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#6b7280] shrink-0 mt-0.5" />
              <div className="text-[12px] text-[#4b5563]">
                {initialData.hasEnvFallback ? (
                  <span>
                    No personal API key saved — currently using the workspace environment fallback key. Add your own free key to use your personal Google AI Studio quota.
                  </span>
                ) : (
                  <span>
                    No Gemini API key configured yet. Paste your free key below or open the{" "}
                    <button
                      type="button"
                      onClick={() => setIsGuideOpen(true)}
                      className="font-semibold text-[#111827] underline cursor-pointer"
                    >
                      step-by-step guide
                    </button>
                    .
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Verify & Save Form */}
          <form onSubmit={handleVerifyAndSaveKey} className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-medium text-[#111827]">
                  {geminiKeyHint ? "Replace Gemini API Key" : "Gemini API Key"}
                </label>
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[#6b7280] hover:text-[#111827] cursor-pointer"
                >
                  {showApiKey ? (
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

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type={showApiKey ? "text" : "password"}
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder="AIza... or AQ.Ab8..."
                  autoComplete="off"
                  spellCheck={false}
                  className="flex-1 bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-2 text-[13px] font-mono text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827]"
                />
                <button
                  type="submit"
                  disabled={isVerifyingKey || !geminiKeyInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {isVerifyingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>{isVerifyingKey ? "Verifying Key..." : "Verify & Save Key"}</span>
                </button>
              </div>
              <p className="text-[11.5px] text-[#6b7280]">
                Social-Hub verifies your key live with Google Gemini before encrypting and saving it.
              </p>
            </div>
          </form>
        </div>
      </section>

      {/* 4. Danger Zone — Permanent Account Deletion (under Keys section) */}
      <section className="rounded-[6px] bg-white border border-rose-300 overflow-hidden">
        <div className="px-5 py-4 border-b border-rose-200 bg-rose-50/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold text-rose-950">
                Danger Zone
              </h2>
              <p className="text-[12px] text-rose-800/80">
                Permanently delete your account and all workspace data.
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 bg-rose-50/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="text-[13px] font-semibold text-rose-950">
              Delete this account
            </p>
            <p className="text-[12px] text-rose-900/80 leading-relaxed">
              Once deleted, your profile, encrypted API keys, connected social channels, saved drafts, publishing history, and scheduled media will be permanently erased and cannot be recovered.
            </p>
          </div>

          <AppleButton
            type="button"
            variant="danger"
            size="md"
            onClick={() => {
              setDeleteEmailConfirm("");
              setDeleteError(null);
              setIsDeleteModalOpen(true);
            }}
            className="shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Account</span>
          </AppleButton>
        </div>
      </section>

      <section className="rounded-[6px] bg-white border border-[#e5e7eb] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#111827]">
              Desktop &amp; Mobile App (PWA)
            </h2>
            <p className="text-[12px] text-[#6b7280] mt-0.5">
              Install Social-Hub on iPhone, iPad, Android, Windows, or Mac for quick full-screen launch.
            </p>
          </div>
          <InstallAppButton variant="card" showInstalledState />
        </div>
      </section>

      <GeminiGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />

      <ConfirmModal
        isOpen={isRemoveConfirmOpen}
        onClose={() => setIsRemoveConfirmOpen(false)}
        onConfirm={handleRemoveKey}
        isLoading={isRemovingKey}
        variant="danger"
        title="Remove Personal Gemini API Key?"
        description="Your encrypted Gemini key will be removed from your profile. You can add a new key anytime."
        confirmLabel="Remove API Key"
      />

      {/* Danger Zone Email Confirmation Modal */}
      {isDeleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/55"
          onClick={() => !isDeletingAccount && setIsDeleteModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
        >
          <div
            className="w-full max-w-md rounded-[8px] bg-white border border-rose-300 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !isDeletingAccount) {
                setIsDeleteModalOpen(false);
              }
            }}
          >
            <div className="px-5 py-4 border-b border-rose-200 bg-rose-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-950">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <h3
                  id="delete-account-modal-title"
                  className="text-[14.5px] font-semibold"
                >
                  Delete Account Permanently
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setIsDeleteModalOpen(false)}
                aria-label="Close delete account modal"
                className="p-1 rounded-[4px] text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  !matchesConfirmationEmail(
                    deleteEmailConfirm,
                    initialData.email
                  ) ||
                  isDeletingAccount
                ) {
                  return;
                }

                setIsDeletingAccount(true);
                setDeleteError(null);
                const res = await deleteOwnAccountAction(deleteEmailConfirm);
                if (!res.success) {
                  setIsDeletingAccount(false);
                  const msg = res.error || "Failed to delete account.";
                  setDeleteError(msg);
                  toast.error(msg);
                  return;
                }

                toast.success("Account deleted permanently.");
                window.location.assign("/login");
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
                <p className="font-semibold">
                  This action is permanent and cannot be undone.
                </p>
                <p className="leading-relaxed text-rose-800">
                  All connected YouTube/Facebook/Instagram accounts, encrypted keys, drafts, and scheduled tasks for{" "}
                  <strong className="font-mono">{initialData.email}</strong>{" "}
                  will be deleted.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-delete-email"
                  className="block font-medium text-neutral-800"
                >
                  Type{" "}
                  <span className="font-mono font-semibold text-rose-700">
                    {initialData.email}
                  </span>{" "}
                  to confirm
                </label>
                <input
                  id="confirm-delete-email"
                  type="email"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  disabled={isDeletingAccount}
                  value={deleteEmailConfirm}
                  onChange={(e) => {
                    setDeleteEmailConfirm(e.target.value);
                    if (deleteError) setDeleteError(null);
                  }}
                  placeholder={initialData.email}
                  className="w-full rounded-[4px] border border-rose-300 bg-white px-3 py-2 text-[13px] font-mono text-neutral-900 placeholder:text-neutral-400 outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-500/20"
                />
                {deleteEmailConfirm.trim().length > 0 &&
                  !matchesConfirmationEmail(
                    deleteEmailConfirm,
                    initialData.email
                  ) && (
                    <p className="text-[11px] text-rose-600">
                      Email does not match your account email yet.
                    </p>
                  )}
              </div>

              {deleteError && (
                <div className="p-2.5 rounded-[4px] bg-rose-100 border border-rose-300 text-rose-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isDeletingAccount}
                  onClick={() => setIsDeleteModalOpen(false)}
                >
                  Cancel
                </AppleButton>
                <AppleButton
                  type="submit"
                  variant="danger"
                  size="sm"
                  isLoading={isDeletingAccount}
                  loadingText="Deleting Account..."
                  disabled={
                    !matchesConfirmationEmail(
                      deleteEmailConfirm,
                      initialData.email
                    ) || isDeletingAccount
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Account</span>
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
