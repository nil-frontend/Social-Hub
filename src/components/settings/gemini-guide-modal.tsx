"use client";

import React from "react";
import { X, ExternalLink, Sparkles, CheckCircle2, KeyRound } from "lucide-react";

interface GeminiGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    step: "1",
    title: "Open Google AI Studio",
    body: "Visit Google AI Studio and sign in with your Google account.",
  },
  {
    step: "2",
    title: "Go to Get API Key",
    body: "Click \"Get API key\" in the left sidebar or top navigation bar.",
  },
  {
    step: "3",
    title: "Create API Key",
    body: "Click \"Create API key\" and pick \"Create API key in new project\" (or select an existing Google Cloud project).",
  },
  {
    step: "4",
    title: "Copy, Paste & Verify",
    body: "Copy the generated API key (for example AIza... or AQ.Ab8...), paste it into Social-Hub Settings, and click \"Verify & Save Key\".",
  },
];

export const GeminiGuideModal: React.FC<GeminiGuideModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[6px] border border-[#e5e7eb] shadow-[0_24px_60px_rgba(17,24,39,0.18)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#e5e7eb] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center text-[#111827]">
              <KeyRound className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#111827]">
                How to Get a Free Gemini API Key
              </h3>
              <p className="text-[11.5px] text-[#6b7280]">
                Takes under 1 minute in Google AI Studio
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-2 sm:p-1 rounded-[4px] text-[#6b7280] hover:text-[#111827] hover:bg-[#f3f4f6] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          <div className="space-y-2.5">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="flex items-start gap-3 p-3 rounded-[6px] border border-[#e5e7eb] bg-[#fafafa]"
              >
                <span className="w-6 h-6 rounded-[4px] bg-[#111827] text-white text-[11px] font-mono font-semibold flex items-center justify-center shrink-0 tabular-nums">
                  {item.step}
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-[#111827]">{item.title}</p>
                  <p className="text-[12px] text-[#4b5563] mt-0.5 leading-relaxed">
                    {item.body}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-[6px] bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-[12px] text-emerald-900 leading-relaxed">
              <strong>Free Tier Included:</strong> Google AI Studio includes up to{" "}
              <span className="font-mono">15 RPM</span> and{" "}
              <span className="font-mono">1,500 requests/day</span> on Gemini Flash models at zero cost. Your key is verified live and stored with AES-256-GCM encryption.
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#e5e7eb] bg-[#f9fafb] flex flex-wrap items-center justify-between gap-2">
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Open Google AI Studio</span>
            <ExternalLink className="w-3 h-3 opacity-80" />
          </a>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[4px] border border-[#e5e7eb] bg-white text-[12.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
