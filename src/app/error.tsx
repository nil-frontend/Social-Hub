"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, RotateCcw, Home, WifiOff } from "lucide-react";

function isLikelyNetworkError(err: Error, isOfflineNow: boolean): boolean {
  if (isOfflineNow) return true;
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network error") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed")
  );
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncNetworkState = () => {
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };
    syncNetworkState();

    const handleOnline = () => {
      setIsOffline(false);
      if (isLikelyNetworkError(error, false)) {
        reset();
      }
    };

    window.addEventListener("offline", syncNetworkState);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", syncNetworkState);
      window.removeEventListener("online", handleOnline);
    };
  }, [error, reset]);

  useEffect(() => {
    if (!isLikelyNetworkError(error, isOffline)) {
      console.error("[App Error Boundary]", error);
    }
  }, [error, isOffline]);

  const networkIssue = isLikelyNetworkError(error, isOffline);

  return (
    <div className="min-h-[60dvh] flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full bg-white border border-neutral-200 rounded-[8px] p-5 sm:p-6 space-y-4 shadow-apple-soft">
        <div className="flex items-start gap-3">
          {networkIssue ? (
            <div className="w-8 h-8 rounded-[6px] bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
              <WifiOff className="w-4 h-4 text-amber-600" strokeWidth={1.65} />
            </div>
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.65} />
          )}
          <div className="space-y-1 min-w-0">
            <h2 className="text-[15px] font-semibold text-neutral-900">
              {networkIssue ? "Network connection lost" : "Something went wrong"}
            </h2>
            <p className="text-xs text-neutral-600 leading-relaxed break-words">
              {networkIssue
                ? "Your device appears to be offline or the connection dropped before this view could finish loading. Once connected, tap Try Again."
                : error.message || "An unexpected client error occurred while rendering this view."}
            </p>
            {!networkIssue && error.digest && (
              <p className="text-[11px] font-mono text-neutral-400">
                ID: {error.digest}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-[4px] bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 text-xs font-medium transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
