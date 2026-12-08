"use client";

import React, { useEffect, useState } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const sync = () =>
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    sync();

    window.addEventListener("offline", sync);
    window.addEventListener("online", sync);
    return () => {
      window.removeEventListener("offline", sync);
      window.removeEventListener("online", sync);
    };
  }, []);

  const networkIssue =
    isOffline ||
    /failed to fetch|networkerror|network error|load failed/i.test(error?.message || "");

  return (
    <html lang="en">
      <body className="bg-neutral-50 text-neutral-900 font-sans antialiased">
        <div className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-md w-full bg-white border border-neutral-200 rounded-[8px] p-5 sm:p-6 space-y-4">
            <h2 className="text-[15px] font-semibold text-neutral-900">
              {networkIssue ? "Network connection lost" : "Application Error"}
            </h2>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {networkIssue
                ? "Your device is offline or the network dropped. Reconnect to internet and tap Reload Workspace — your drafts and connected accounts are safe."
                : error.message || "A critical error occurred. Your drafts and connected accounts are safe."}
            </p>
            <button
              type="button"
              onClick={() => reset()}
              className="px-3.5 py-2 sm:py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium cursor-pointer"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
