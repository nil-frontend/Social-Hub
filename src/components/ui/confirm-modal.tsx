"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, X } from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";

export interface ConfirmDetailRow {
  label: string;
  value: string;
}

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  isLoading?: boolean;
  details?: ConfirmDetailRow[];
  warningTitle?: string;
  warningMessage?: string;
  warningItems?: string[];
  warningAction?: {
    label: string;
    onClick: () => void;
  };
  requireConfirmText?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  isLoading = false,
  details = [],
  warningTitle,
  warningMessage,
  warningItems = [],
  warningAction,
  requireConfirmText,
}) => {
  const [typedConfirm, setTypedConfirm] = useState("");

  useEffect(() => {
    if (!isOpen) setTypedConfirm("");
  }, [isOpen]);

  if (!isOpen) return null;

  const isConfirmMatched = requireConfirmText
    ? typedConfirm.trim().toLowerCase() === requireConfirmText.trim().toLowerCase()
    : true;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
      onClick={() => !isLoading && onClose()}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-7 h-7 rounded-[4px] border flex items-center justify-center shrink-0 ${
                variant === "danger"
                  ? "bg-rose-50 border-rose-200 text-rose-600"
                  : "bg-neutral-100 border-neutral-200 text-neutral-800"
              }`}
            >
              {variant === "danger" ? (
                <AlertTriangle className="w-4 h-4" strokeWidth={1.65} />
              ) : (
                <HelpCircle className="w-4 h-4" strokeWidth={1.65} />
              )}
            </div>
            <h3 className="text-[14.5px] font-semibold text-neutral-900">
              {title}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          <p className="text-[13px] text-neutral-600 leading-relaxed">
            {description}
          </p>

          {details.length > 0 && (
            <div className="p-3 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-1.5 text-xs">
              {details.map((row, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3">
                  <span className="text-neutral-500">{row.label}</span>
                  <span className="font-medium text-neutral-900 text-right tabular-nums truncate">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {(warningMessage || warningItems.length > 0) && (
            <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 space-y-1.5 text-[12px] text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  {warningTitle && <p className="font-semibold text-amber-950">{warningTitle}</p>}
                  {warningMessage && <p className="leading-snug">{warningMessage}</p>}
                  {warningItems.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 font-mono text-[11px] text-amber-900">
                      {warningItems.map((name, idx) => (
                        <li key={idx} className="truncate">
                          {name}
                        </li>
                      ))}
                    </ul>
                  )}
                  {warningAction && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={warningAction.onClick}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-950 underline underline-offset-2 hover:text-amber-800 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{warningAction.label}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {requireConfirmText && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-700">
                Type <span className="font-mono font-semibold text-rose-700">{requireConfirmText}</span> to confirm
              </label>
              <input
                type="text"
                value={typedConfirm}
                onChange={(e) => setTypedConfirm(e.target.value)}
                disabled={isLoading}
                autoComplete="off"
                spellCheck={false}
                placeholder={`Type ${requireConfirmText}`}
                className="w-full px-3 py-2 text-[13px] rounded-[4px] border border-neutral-300 bg-white text-neutral-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15 disabled:opacity-60"
              />
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <AppleButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isLoading}
          >
            {cancelLabel}
          </AppleButton>
          <AppleButton
            type="button"
            variant={variant === "danger" ? "danger" : "primary"}
            size="sm"
            onClick={() => {
              if (!isConfirmMatched) return;
              onConfirm();
            }}
            disabled={!isConfirmMatched}
            isLoading={isLoading}
          >
            {variant !== "danger" && <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>{confirmLabel}</span>
          </AppleButton>
        </div>
      </div>
    </div>
  );
};
