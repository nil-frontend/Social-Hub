"use client";

import React, { useState } from "react";
import toast from "react-hot-toast";
import { AlertCircle, AlertTriangle, Trash2, X } from "lucide-react";
import { deleteOwnAccountAction } from "@/app/actions/settings";
import { matchesConfirmationEmail } from "@/lib/validation/schemas";
import { AppleButton } from "@/components/ui/apple/button";
import { formatClientActionError } from "@/lib/utils/server-action-error";

interface DangerZoneCardProps {
  email: string;
  compact?: boolean;
}

/**
 * Reusable Danger Zone permanent account-deletion card & email confirmation modal.
 * Used both on active `/settings` and on `/account-status` so every user state
 * (unverified, pending, expired, suspended, rejected) can exercise DPDP erasure.
 */
export const DangerZoneCard: React.FC<DangerZoneCardProps> = ({
  email,
  compact = false,
}) => {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteEmailConfirm, setDeleteEmailConfirm] = useState("");
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  return (
    <>
      <section className="rounded-[6px] bg-white border border-rose-300 overflow-hidden">
        <div
          className={`${
            compact ? "px-4 py-3" : "px-5 py-4"
          } border-b border-rose-200 bg-rose-50/90 flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-rose-950">
                Danger Zone
              </h2>
              <p className="text-[11.5px] text-rose-800/80">
                Permanently delete your account and all workspace data.
              </p>
            </div>
          </div>
        </div>

        <div
          className={`${
            compact ? "p-4" : "p-5"
          } bg-rose-50/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
        >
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
            size={compact ? "sm" : "md"}
            disabled={!email}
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
                  !matchesConfirmationEmail(deleteEmailConfirm, email) ||
                  isDeletingAccount
                ) {
                  return;
                }

                setIsDeletingAccount(true);
                setDeleteError(null);
                try {
                  const res = await deleteOwnAccountAction(deleteEmailConfirm);
                  if (!res.success) {
                    const msg = res.error || "Failed to delete account.";
                    setDeleteError(msg);
                    toast.error(msg);
                    return;
                  }

                  toast.success("Account deleted permanently.");
                  window.location.assign("/login");
                } catch (err) {
                  const msg = formatClientActionError(err, "Failed to delete account.");
                  setDeleteError(msg);
                  toast.error(msg);
                } finally {
                  setIsDeletingAccount(false);
                }
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
                <p className="font-semibold">
                  This action is permanent and cannot be undone.
                </p>
                <p className="leading-relaxed text-rose-800">
                  All connected YouTube/Facebook/Instagram accounts, encrypted keys, drafts, scheduled media, and tasks for{" "}
                  <strong className="font-mono">{email}</strong> will be deleted.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-delete-email"
                  className="block font-medium text-neutral-800"
                >
                  Type{" "}
                  <span className="font-mono font-semibold text-rose-700">
                    {email}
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
                  placeholder={email}
                  className="w-full rounded-[4px] border border-rose-300 bg-white px-3 py-2 text-[13px] font-mono text-neutral-900 placeholder:text-neutral-400 outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-500/20"
                />
                {deleteEmailConfirm.trim().length > 0 &&
                  !matchesConfirmationEmail(deleteEmailConfirm, email) && (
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
                    !matchesConfirmationEmail(deleteEmailConfirm, email) ||
                    isDeletingAccount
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
    </>
  );
};
