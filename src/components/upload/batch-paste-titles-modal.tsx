"use client";

import React, { useState } from "react";
import { X, ListPlus } from "lucide-react";

interface BatchPasteTitlesModalProps {
  isOpen: boolean;
  queueCount: number;
  onClose: () => void;
  onApplyLines: (entries: { title: string; hook?: string }[]) => void;
}

export const BatchPasteTitlesModal: React.FC<BatchPasteTitlesModalProps> = ({
  isOpen,
  queueCount,
  onClose,
  onApplyLines,
}) => {
  const [rawText, setRawText] = useState("");

  if (!isOpen) return null;

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsedEntries = lines.map((line) => {
    const pipeIdx = line.indexOf("|");
    if (pipeIdx > 0) {
      return {
        title: line.slice(0, pipeIdx).trim(),
        hook: line.slice(pipeIdx + 1).trim() || undefined,
      };
    }
    return { title: line };
  });

  const matchedCount = Math.min(parsedEntries.length, queueCount);

  const handleApply = () => {
    if (parsedEntries.length === 0) return;
    onApplyLines(parsedEntries);
    setRawText("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[6px] border border-[#e5e7eb] shadow-[0_20px_50px_rgba(17,24,39,0.16)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <ListPlus className="w-4 h-4 text-[#111827]" />
            <h3 className="text-[14px] font-semibold text-[#111827]">
              Paste Titles List
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 sm:p-1 rounded-[4px] text-[#6b7280] hover:text-[#111827] hover:bg-[#f3f4f6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
          <p className="text-[12.5px] text-[#4b5563]">
            Paste one title per line (from Notes, Notion, or Google Sheets). Optionally include a
            description hook using <code className="px-1 py-0.5 bg-[#f3f4f6] rounded text-[11px]">Title | 1-line hook</code>.
          </p>

          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={7}
            placeholder={"Why Silence Wins Arguments | Most people lose respect by talking too fast.\nGuard Your Reputation First | One careless post takes years to rebuild."}
            className="w-full rounded-[4px] border border-[#e5e7eb] bg-white px-3 py-2 text-[12.5px] text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827] font-mono"
            autoFocus
          />

          <div className="flex items-center justify-between text-[12px] text-[#6b7280] tabular-nums">
            <span>
              Matched <strong className="text-[#111827]">{matchedCount}</strong> of{" "}
              <strong className="text-[#111827]">{queueCount}</strong> queued videos
            </span>
            {parsedEntries.length > queueCount && (
              <span className="text-amber-600">
                Extra {parsedEntries.length - queueCount} line(s) ignored
              </span>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-[#e5e7eb] bg-[#f9fafb] flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={matchedCount === 0}
            onClick={handleApply}
            className="px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
          >
            Apply to {matchedCount} Video{matchedCount !== 1 ? "s" : ""}
          </button>
        </div>
      </div>
    </div>
  );
};
