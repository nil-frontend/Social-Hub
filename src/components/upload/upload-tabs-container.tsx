"use client";

import React, { useState } from "react";
import { UploadWizard } from "@/components/upload/upload-wizard";
import { BatchUploadWizard } from "@/components/upload/batch-upload-wizard";
import type { SocialAccount } from "@/types/database";
import { UploadCloud, Layers } from "lucide-react";

interface UploadTabsContainerProps {
  channels: SocialAccount[];
}

export const UploadTabsContainer: React.FC<UploadTabsContainerProps> = ({
  channels,
}) => {
  const [activeTab, setActiveTab] = useState<"single" | "batch">("single");

  return (
    <div className="space-y-6">
      {/* Apple-styled Segmented Tab Switcher */}
      <div className="flex items-center justify-center sm:justify-start">
        <div className="inline-flex items-center bg-apple-parchment p-1 rounded-2xl border border-apple-hairline shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("single")}
            className={`px-4 py-1.5 text-xs font-medium rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "single"
                ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                : "text-apple-ink-muted hover:text-apple-ink"
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Single Distribution</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("batch")}
            className={`px-4 py-1.5 text-xs font-medium rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "batch"
                ? "bg-apple-canvas text-apple-ink shadow-2xs font-semibold"
                : "text-apple-ink-muted hover:text-apple-ink"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batch Queue (Staggered)</span>
          </button>
        </div>
      </div>

      {/* Active Tab Wizard */}
      {activeTab === "single" ? (
        <UploadWizard channels={channels} />
      ) : (
        <BatchUploadWizard channels={channels} />
      )}
    </div>
  );
};
