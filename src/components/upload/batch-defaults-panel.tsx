"use client";

import React, { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Sparkles,
  Bookmark,
  Trash2,
  ListPlus,
  Wand2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Type,
} from "lucide-react";
import { TagInput } from "@/components/upload/tag-input";
import { YOUTUBE_CATEGORIES } from "@/lib/youtube/categories";
import {
  loadBatchPresets,
  saveBatchPreset,
  deleteBatchPreset,
  type BatchDefaultsConfig,
  type BatchMetadataPreset,
} from "@/lib/batch/metadata-templates";

interface BatchDefaultsPanelProps {
  defaults: BatchDefaultsConfig;
  onChange: (next: BatchDefaultsConfig) => void;
  queueCount: number;
  isGeneratingAI: boolean;
  onRunAIPolish: (topicContext: string, tone: "viral" | "educational" | "storytelling") => void;
  onOpenPasteTitles: () => void;
  onApplyTitlePattern: (pattern: string) => void;
  onCleanAllFilenames: () => void;
}

const DESCRIPTION_TOKENS = ["{{hook}}", "{{title}}", "{{index}}", "{{date}}"] as const;

export const BatchDefaultsPanel: React.FC<BatchDefaultsPanelProps> = ({
  defaults,
  onChange,
  queueCount,
  isGeneratingAI,
  onRunAIPolish,
  onOpenPasteTitles,
  onApplyTitlePattern,
  onCleanAllFilenames,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [presets, setPresets] = useState<BatchMetadataPreset[]>([]);
  const [newPresetName, setNewPresetName] = useState("");
  const [isSavingPreset, setIsSavingPreset] = useState(false);

  const [aiTopic, setAiTopic] = useState("");
  const [aiTone, setAiTone] = useState<"viral" | "educational" | "storytelling">("viral");
  const [titlePattern, setTitlePattern] = useState("Part {{index}} | {{title}}");

  useEffect(() => {
    setPresets(loadBatchPresets());
  }, []);

  const handleSavePreset = () => {
    if (!newPresetName.trim()) {
      toast.error("Enter a preset name first.");
      return;
    }
    const updated = saveBatchPreset(newPresetName, defaults);
    setPresets(updated);
    setNewPresetName("");
    setIsSavingPreset(false);
    toast.success("Metadata preset saved.");
  };

  const handleLoadPreset = (preset: BatchMetadataPreset) => {
    onChange(preset.config);
    toast.success(`Loaded "${preset.name}" preset.`);
  };

  const handleDeletePreset = (id: string) => {
    const updated = deleteBatchPreset(id);
    setPresets(updated);
    toast.success("Preset deleted.");
  };

  const insertToken = (token: string) => {
    const current = defaults.descriptionTemplate;
    const spacer = current.length > 0 && !current.endsWith(" ") && !current.endsWith("\n") ? " " : "";
    onChange({
      ...defaults,
      descriptionTemplate: `${current}${spacer}${token}`,
    });
  };

  return (
    <section className="rounded-[6px] bg-white border border-[#e5e7eb] shadow-[0_1px_2px_rgba(17,24,39,0.03)] overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-2 bg-[#fafafa]">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className="flex items-center gap-2 text-left cursor-pointer"
        >
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[#111827]">
            Batch Metadata Defaults & Templates
          </span>
          <span className="text-[11px] text-[#6b7280] font-normal">
            (Applies to all {queueCount} video{queueCount !== 1 ? "s" : ""} unless overridden)
          </span>
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#6b7280]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#6b7280]" />
          )}
        </button>

        {/* Quick Preset Pills + Save Button */}
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className="inline-flex items-center rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] overflow-hidden"
            >
              <button
                type="button"
                onClick={() => handleLoadPreset(preset)}
                className="px-2 py-1 font-medium text-[#111827] hover:bg-[#f3f4f6] cursor-pointer"
                title="Apply preset defaults"
              >
                {preset.name}
              </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(preset.id)}
                  className="px-2 py-1.5 sm:px-1.5 sm:py-1 text-[#9ca3af] hover:text-rose-600 hover:bg-rose-50 border-l border-[#e5e7eb] cursor-pointer"
                  title="Delete preset"
                  aria-label={`Delete ${preset.name}`}
                >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          {isSavingPreset ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSavePreset();
                  } else if (e.key === "Escape") {
                    setIsSavingPreset(false);
                  }
                }}
                placeholder="Preset name..."
                className="w-28 px-2 py-1 text-[11.5px] border border-[#111827] rounded-[4px] outline-none bg-white text-[#111827]"
                autoFocus
              />
              <button
                type="button"
                onClick={handleSavePreset}
                className="px-2 py-1 rounded-[4px] bg-[#111827] text-white text-[11.5px] font-medium cursor-pointer"
              >
                Save
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsSavingPreset(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
            >
              <Bookmark className="w-3 h-3" />
              <span>Save Preset</span>
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="p-4 space-y-4">
          {/* Bulk Title & AI Helper Toolbar */}
          <div className="p-3 rounded-[6px] bg-[#f9fafb] border border-[#e5e7eb] space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="AI Topic Context (e.g., 48 Laws of Power Bangla short explanations)..."
                className="flex-1 bg-white border border-[#e5e7eb] rounded-[4px] px-3 py-1.5 text-[12.5px] text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827]"
              />
              <select
                value={aiTone}
                onChange={(e) => setAiTone(e.target.value as any)}
                className="bg-white border border-[#e5e7eb] rounded-[4px] px-2.5 py-1.5 text-[12px] text-[#111827] outline-none focus:border-[#111827]"
              >
                <option value="viral">Viral Hook</option>
                <option value="educational">Educational</option>
                <option value="storytelling">Storytelling</option>
              </select>
              <button
                type="button"
                disabled={isGeneratingAI || queueCount === 0}
                onClick={() => onRunAIPolish(aiTopic, aiTone)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12px] font-semibold hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {isGeneratingAI ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{isGeneratingAI ? "Polishing Queue..." : "AI Polish All"}</span>
              </button>
            </div>

            {/* Quick Bulk Title Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#e5e7eb]">
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <Type className="w-3.5 h-3.5 text-[#6b7280] shrink-0" />
                <input
                  type="text"
                  value={titlePattern}
                  onChange={(e) => setTitlePattern(e.target.value)}
                  placeholder="Part {{index}} | {{title}}"
                  className="w-full sm:w-44 bg-white border border-[#e5e7eb] rounded-[4px] px-2 py-1.5 sm:py-1 text-[11.5px] font-mono text-[#111827] outline-none focus:border-[#111827]"
                />
                <button
                  type="button"
                  onClick={() => onApplyTitlePattern(titlePattern)}
                  className="px-2.5 py-1.5 sm:py-1 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#111827] hover:bg-[#f3f4f6] cursor-pointer"
                >
                  Apply Title Pattern
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onCleanAllFilenames}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
                  title="Strip 1080x1920, HD, FDownloader prefixes, and (1) from filenames"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Clean Filenames</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenPasteTitles}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-[4px] border border-[#e5e7eb] bg-white text-[11.5px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
                >
                  <ListPlus className="w-3 h-3" />
                  <span>Paste Titles List</span>
                </button>
              </div>
            </div>
          </div>

          {/* Shared Description Template */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[12px] font-medium text-[#111827]">
                Shared Description & Caption Template
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {DESCRIPTION_TOKENS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => insertToken(token)}
                    className="px-2 py-1 sm:px-1.5 sm:py-0.5 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] text-[11px] font-mono text-[#374151] hover:border-[#111827] hover:text-[#111827] cursor-pointer"
                  >
                    +{token}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              maxLength={5000}
              value={defaults.descriptionTemplate}
              onChange={(e) =>
                onChange({ ...defaults, descriptionTemplate: e.target.value })
              }
              placeholder="{{hook}}&#10;&#10;Watch till the end & follow for the next part!"
              className="w-full rounded-[4px] border border-[#e5e7eb] bg-white px-3 py-2 text-[12.5px] text-[#111827] placeholder:text-[#9ca3af] outline-none focus:border-[#111827]"
            />
          </div>

          {/* Shared Niche Tags + Privacy + Category */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div>
              <TagInput
                tags={defaults.defaultTags}
                onChange={(nextTags) => onChange({ ...defaults, defaultTags: nextTags })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#111827]">
                  Privacy Status
                </label>
                <select
                  value={defaults.privacyStatus}
                  onChange={(e) =>
                    onChange({
                      ...defaults,
                      privacyStatus: e.target.value as "public" | "unlisted" | "private",
                    })
                  }
                  className="w-full h-[44px] bg-white border border-[#e5e7eb] rounded-[4px] px-2.5 text-[12.5px] text-[#111827] outline-none focus:border-[#111827]"
                >
                  <option value="public">Public (on release)</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#111827]">
                  YouTube Category
                </label>
                <select
                  value={defaults.categoryId}
                  onChange={(e) => onChange({ ...defaults, categoryId: e.target.value })}
                  className="w-full h-[44px] bg-white border border-[#e5e7eb] rounded-[4px] px-2.5 text-[12.5px] text-[#111827] outline-none focus:border-[#111827]"
                >
                  {YOUTUBE_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
