"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="bg-neutral-50 text-neutral-900 font-sans antialiased">
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-neutral-200 rounded-[6px] p-6 space-y-4">
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Application Error
            </h2>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {error.message || "A critical error occurred. Your drafts and connected accounts are safe."}
            </p>
            <button
              type="button"
              onClick={() => reset()}
              className="px-3 py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium cursor-pointer"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
