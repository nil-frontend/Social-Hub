"use client";

import React, { useEffect, useState } from "react";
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
import {
  formatMetaPlatformsLabel,
  verifyHostedVideoUrlClient,
} from "@/lib/storage/validate-hosted-url-client";

interface HostedUrlFieldProps {
  verifiedUrl?: string;
  onVerifiedUrlChange: (url: string | undefined) => void;
  rawInputUrl?: string;
  onRawInputChange?: (raw: string) => void;
  externalError?: string | null;
  fileName?: string;
  fileSizeBytes?: number;
  hasInstagram?: boolean;
  hasFacebook?: boolean;
  isScheduled?: boolean;
  compact?: boolean;
}

export const HostedUrlField: React.FC<HostedUrlFieldProps> = ({
  verifiedUrl,
  onVerifiedUrlChange,
  rawInputUrl,
  onRawInputChange,
  externalError,
  fileName,
  fileSizeBytes,
  hasInstagram = true,
  hasFacebook = false,
  isScheduled = true,
  compact = false,
}) => {
  const [localInputUrl, setLocalInputUrl] = useState(rawInputUrl ?? verifiedUrl ?? "");
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [verifiedInfo, setVerifiedInfo] = useState<{
    provider: string;
    sizeBytes: number | null;
  } | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const inputUrl = rawInputUrl !== undefined ? rawInputUrl : localInputUrl;

  useEffect(() => {
    if (verifiedUrl && rawInputUrl === undefined) {
      setLocalInputUrl(verifiedUrl);
    }
  }, [verifiedUrl, rawInputUrl]);

  const handleInputChange = (val: string) => {
    if (onRawInputChange) {
      onRawInputChange(val);
    } else {
      setLocalInputUrl(val);
    }
    setValidationError(null);
    setVerifiedInfo(null);
    if (verifiedUrl) {
      onVerifiedUrlChange(undefined);
    }
  };

  const handleValidate = async () => {
    setIsValidating(true);
    setValidationError(null);

    const res = await verifyHostedVideoUrlClient(inputUrl);
    setIsValidating(false);

    if (!res.ok) {
      setValidationError(res.error);
      onVerifiedUrlChange(undefined);
      toast.error(res.error);
      return;
    }

    onVerifiedUrlChange(res.normalizedUrl);
    if (onRawInputChange) {
      onRawInputChange(res.normalizedUrl);
    } else {
      setLocalInputUrl(res.normalizedUrl);
    }
    setVerifiedInfo({
      provider: res.provider,
      sizeBytes: res.sizeBytes,
    });
    toast.success("Hosted video URL verified & reachable.");
  };

  const handleClear = () => {
    if (onRawInputChange) {
      onRawInputChange("");
    } else {
      setLocalInputUrl("");
    }
    setValidationError(null);
    setVerifiedInfo(null);
    onVerifiedUrlChange(undefined);
  };

  const isOver50Mb = Boolean(fileSizeBytes && fileSizeBytes > 50 * 1024 * 1024);
  const sizeMb = fileSizeBytes ? `${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB` : null;
  const metaLabel = formatMetaPlatformsLabel(hasInstagram, hasFacebook);
  const displayError = validationError || externalError || null;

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
          {isOver50Mb && !verifiedUrl ? (
            <AlertCircle
              className="w-3.5 h-3.5 text-rose-600 shrink-0"
              aria-label="Action needed for >50 MB Meta upload"
            />
          ) : (
            <Link2 className="w-3.5 h-3.5 text-[#111827] shrink-0" />
          )}
          <span className="text-[12px] font-semibold text-[#111827]">
            Hosted Video URL ({metaLabel} {isOver50Mb ? ">50 MB" : "Videos"})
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
          <span>See Hosted URL Guide</span>
        </button>
      </div>

      {!verifiedUrl && fileName && (
        <p className="text-[11.5px] text-amber-900 leading-snug">
          {hasInstagram && isScheduled ? (
            <>
              <strong className="font-semibold">{fileName}</strong> exceeds 50 MB. Paste &amp; verify a public Google Drive, Dropbox, or CDN MP4 URL — otherwise <strong>{metaLabel}</strong> distribution will fail or be skipped for scheduled Instagram drops.
            </>
          ) : (
            <>
              <strong className="font-semibold">{fileName}</strong> exceeds 50 MB — direct browser streaming or chunked upload to <strong>{metaLabel}</strong> can fail or time out on large files. Paste &amp; verify a public Google Drive, Dropbox, or CDN MP4 URL so Meta fetches it reliably.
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
            {hasInstagram && isScheduled
              ? ` — ready for ${metaLabel} (skips Supabase Storage).`
              : ` — ready for direct ${metaLabel} fetch.`}
          </span>
        </div>
      )}

      {inputUrl.trim().length > 0 && !verifiedUrl && !displayError && !isValidating && (
        <div className="flex items-start gap-1.5 text-[11.5px] text-amber-800 font-medium">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-snug">
            Link pasted but not verified yet &mdash; click <strong>Verify URL</strong> or Distribute will auto-verify it before publishing.
          </span>
        </div>
      )}

      {displayError && (
        <div className="flex items-start gap-1.5 text-[11.5px] text-rose-700">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-snug">{displayError}</span>
        </div>
      )}

      <HostedUrlGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
    </div>
  );
};
