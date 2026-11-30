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
    <div className="space-y-5">
      {/* Minimalist Segmented Tab Switcher */}
      <div className="flex items-center justify-center sm:justify-start">
        <div className="inline-flex items-center bg-neutral-100 p-1 rounded-[6px] border border-neutral-200">
          <button
            type="button"
            onClick={() => setActiveTab("single")}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "single"
                ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Single Distribution</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("batch")}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "batch"
                ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
                : "text-neutral-500 hover:text-neutral-900"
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
