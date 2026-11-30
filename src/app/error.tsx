"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, RotateCcw, Home } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[App Error Boundary]", error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-neutral-200 rounded-[6px] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.65} />
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Something went wrong
            </h2>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {error.message || "An unexpected client error occurred while rendering this view."}
            </p>
            {error.digest && (
              <p className="text-[11px] font-mono text-neutral-400">
                ID: {error.digest}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-neutral-100">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 text-xs font-medium transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
