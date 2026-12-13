"use client";

import React, { useState } from "react";
import toast from "react-hot-toast";
import {
  Link2,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  X,
} from "lucide-react";
import { HostedUrlGuideModal } from "@/components/upload/hosted-url-guide-modal";

interface HostedUrlFieldProps {
  verifiedUrl?: string;
  onVerifiedUrlChange: (url: string | undefined) => void;
  fileName?: string;
  fileSizeBytes?: number;
  isScheduled?: boolean;
  compact?: boolean;
}

export const HostedUrlField: React.FC<HostedUrlFieldProps> = ({
  verifiedUrl,
  onVerifiedUrlChange,
  fileName,
  fileSizeBytes,
  isScheduled = true,
  compact = false,
}) => {
  const [inputUrl, setInputUrl] = useState(verifiedUrl || "");
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [verifiedInfo, setVerifiedInfo] = useState<{
    provider: string;
    sizeBytes: number | null;
  } | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const handleInputChange = (val: string) => {
    setInputUrl(val);
    setValidationError(null);
    setVerifiedInfo(null);
    if (verifiedUrl) {
      onVerifiedUrlChange(undefined);
    }
  };

  const handleValidate = async () => {
    if (!inputUrl.trim()) {
      setValidationError("Paste a Google Drive, Dropbox, or direct HTTPS MP4 link first.");
      return;
    }

    setIsValidating(true);
    setValidationError(null);

    try {
      const res = await fetch("/api/storage/validate-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: inputUrl.trim() }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid || !data.normalizedUrl) {
        const msg = data.error || "URL failed video reachability check.";
        setValidationError(msg);
        onVerifiedUrlChange(undefined);
        toast.error(msg);
        return;
      }

      onVerifiedUrlChange(data.normalizedUrl);
      setInputUrl(data.normalizedUrl);
      setVerifiedInfo({
        provider: data.provider || "direct",
        sizeBytes: typeof data.sizeBytes === "number" ? data.sizeBytes : null,
      });
      toast.success("Hosted video URL verified & reachable.");
    } catch (err: any) {
      const msg = err?.message || "Failed to validate Hosted Video URL.";
      setValidationError(msg);
      onVerifiedUrlChange(undefined);
      toast.error(msg);
    } finally {
      setIsValidating(false);
    }
  };

  const handleClear = () => {
    setInputUrl("");
    setValidationError(null);
    setVerifiedInfo(null);
    onVerifiedUrlChange(undefined);
  };

  const sizeMb = fileSizeBytes ? `${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB` : null;

  return (
    <div
      className={`rounded-[6px] border ${
        verifiedUrl
          ? "bg-emerald-50/70 border-emerald-200"
          : "bg-amber-50/70 border-amber-200"
      } ${compact ? "p-2.5" : "p-3.5"} space-y-2`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Link2 className="w-3.5 h-3.5 text-[#111827] shrink-0" />
          <span className="text-[12px] font-semibold text-[#111827]">
            Hosted Video URL (Instagram {fileSizeBytes && fileSizeBytes > 50 * 1024 * 1024 ? ">50 MB" : "Reels"})
          </span>
          {sizeMb && !verifiedUrl && (
            <span className="text-[11px] font-mono text-amber-800 tabular-nums">
              ({sizeMb})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsGuideOpen(true)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#111827] hover:underline cursor-pointer"
        >
          <HelpCircle className="w-3 h-3" />
          <span>How to get Hosted URL</span>
        </button>
      </div>

      {!verifiedUrl && fileName && (
        <p className="text-[11.5px] text-amber-900 leading-snug">
          {isScheduled ? (
            <>
              <strong className="font-semibold">{fileName}</strong> exceeds Supabase Free&apos;s 50 MB storage cap. Paste &amp; verify a public Google Drive, Dropbox, or CDN MP4 URL — otherwise this video will not be scheduled on Instagram.
            </>
          ) : (
            <>
              <strong className="font-semibold">{fileName}</strong> exceeds 50 MB — direct browser streaming to Instagram frequently fails or times out on large files. Paste &amp; verify a public Google Drive, Dropbox, or CDN MP4 URL so Meta fetches the Reel reliably.
            </>
          )}
        </p>
      )}

      <div className="flex flex-col sm:flex-row gap-1.5">
        <div className="relative flex-1">
          <input
            type="url"
            value={inputUrl}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="https://drive.google.com/file/d/... or https://dropbox.com/..."
            className="w-full bg-white border border-[#e5e7eb] rounded-[4px] pl-2.5 pr-7 py-1.5 text-[12px] font-mono text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827]"
          />
          {inputUrl && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear URL"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#9ca3af] hover:text-[#111827] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isValidating || !inputUrl.trim()}
          onClick={handleValidate}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer shrink-0"
        >
          {isValidating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5" />
          )}
          <span>{isValidating ? "Checking..." : verifiedUrl ? "Re-verify" : "Verify URL"}</span>
        </button>
      </div>

      {verifiedUrl && (
        <div className="flex items-center gap-1.5 text-[11.5px] text-emerald-800 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            Verified reachable stream
            {verifiedInfo?.provider ? ` (${verifiedInfo.provider})` : ""}
            {verifiedInfo?.sizeBytes
              ? ` • ${(verifiedInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
              : ""}
            {isScheduled
              ? " — skips Supabase Storage."
              : " — ready for direct Instagram Reels fetch."}
          </span>
        </div>
      )}

      {inputUrl.trim().length > 0 && !verifiedUrl && !validationError && !isValidating && (
        <div className="flex items-start gap-1.5 text-[11.5px] text-amber-800 font-medium">
          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span className="leading-snug">
            Not verified yet &mdash; click <strong>Verify URL</strong> above before distributing so Instagram uses this link.
          </span>
        </div>
      )}

      {validationError && (
        <div className="flex items-start gap-1.5 text-[11.5px] text-rose-700">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-snug">{validationError}</span>
        </div>
      )}

      <HostedUrlGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
    </div>
  );
};
