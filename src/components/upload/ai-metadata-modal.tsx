"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { generateVideoMetadataAction } from "@/app/actions/ai";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { GeneratedMetadataOutput } from "@/lib/ai/gemini-client";
import {
  Sparkles,
  X,
  Check,
  RefreshCw,
  Copy,
  AlertCircle,
  HelpCircle,
  Hash,
  ListTree,
  Tag,
  FolderTree,
  Flame,
  BookOpen,
  Compass,
  Settings,
  ArrowRight,
} from "lucide-react";

interface AIMetadataModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTopic?: string;
  durationSeconds?: number;
  onApply: (metadata: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
  }) => void;
}

export const AIMetadataModal: React.FC<AIMetadataModalProps> = ({
  isOpen,
  onClose,
  initialTopic = "",
  durationSeconds,
  onApply,
}) => {
  const [topic, setTopic] = useState(initialTopic);
  const [tone, setTone] = useState<"viral" | "educational" | "storytelling">("viral");
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suggestSettingsKey, setSuggestSettingsKey] = useState(false);

  const [result, setResult] = useState<GeneratedMetadataOutput | null>(null);
  const [selectedTitleType, setSelectedTitleType] = useState<
    "viral" | "educational" | "storytelling"
  >("viral");
  const [activeTitle, setActiveTitle] = useState("");
  const [activeDescription, setActiveDescription] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState("22");
  const [activeHashtagPlatform, setActiveHashtagPlatform] = useState<
    "youtube" | "instagram" | "facebook"
  >("youtube");

  const [copiedSection, setCopiedSection] = useState<string | null>(null);

  // Sync initial topic when modal opens
  useEffect(() => {
    if (isOpen && initialTopic && !topic) {
      setTopic(initialTopic);
    }
  }, [isOpen, initialTopic, topic]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (!topic.trim()) return;
    setIsGenerating(true);
    setErrorMessage(null);
    setSuggestSettingsKey(false);

    let res: Awaited<ReturnType<typeof generateVideoMetadataAction>>;
    try {
      res = await generateVideoMetadataAction({
        topicOrSummary: topic,
        tone,
        durationSeconds,
      });
    } catch (err) {
      setErrorMessage(formatClientActionError(err, "Failed to generate metadata."));
      return;
    } finally {
      setIsGenerating(false);
    }

    if (!res.success || !res.data) {
      setErrorMessage(res.error || "Failed to generate metadata.");
      setSuggestSettingsKey(Boolean(res.suggestSettingsKey));
      return;
    }

    const data = res.data;
    const rawCatId = String(data.recommendedCategoryId || "").trim();
    const safeCategoryId = /^\d{1,4}$/.test(rawCatId) ? rawCatId : "22";
    const safeTitle =
      (data.titles && typeof data.titles === "object" && data.titles[tone]) ||
      data.selectedTitle ||
      "";
    setResult(data);
    setSelectedTitleType(tone);
    setActiveTitle(safeTitle);
    setActiveDescription(data.description || "");
    setActiveTags(Array.isArray(data.tags) ? data.tags : []);
    setActiveCategoryId(safeCategoryId);
  };

  const handleTitleSelect = (type: "viral" | "educational" | "storytelling") => {
    if (!result) return;
    setSelectedTitleType(type);
    const nextTitle =
      (result.titles && typeof result.titles === "object" && result.titles[type]) ||
      result.selectedTitle ||
      "";
    setActiveTitle(nextTitle);
  };

  const handleCopyText = (text: string, section: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSection(section);
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const handleApply = () => {
    onApply({
      title: activeTitle,
      description: activeDescription,
      tags: activeTags,
      categoryId: activeCategoryId,
    });
    onClose();
  };

  const totalTagChars = activeTags.join(", ").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 md:p-8">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-neutral-950/45 transition-opacity"
        onClick={onClose}
      />

      {/* Modal Surface */}
      <div className="relative w-full max-w-4xl max-h-[92dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product z-10 overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-[6px] bg-purple-50 border border-purple-200 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-purple-600" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold text-neutral-900 tracking-tight">
                  AI Content Engine
                </h2>
                <AppleBadge variant="neutral" className="text-[10px] uppercase font-mono">
                  Gemini AI
                </AppleBadge>
              </div>
              <p className="text-[12px] text-neutral-500">
                Auto-generate viral titles, SEO description with chapters, search tags & platform hashtags.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Input & Tone Controls */}
          <div className="space-y-4 p-4 rounded-[6px] bg-neutral-50 border border-neutral-200">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-apple-ink flex flex-wrap items-center justify-between gap-1">
                <span>Video Topic, Context, or Draft Hook</span>
                <span className="text-[11px] text-apple-ink-muted font-normal">
                  {durationSeconds ? `Video duration: ~${Math.round(durationSeconds)}s` : ""}
                </span>
              </label>
              <textarea
                rows={2}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. 5 hidden secrets in iOS 18 you must try, or paste a quick summary of the video content..."
                className="w-full bg-apple-canvas text-apple-ink text-[13.5px] border border-apple-hairline rounded-xl px-3.5 py-2.5 outline-none focus:border-apple-blue-focus focus:ring-2 focus:ring-apple-blue/20 transition-all resize-none placeholder:text-apple-ink-muted/50"
              />
            </div>

            {/* Tone Selector Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                <span className="text-xs font-medium text-apple-ink">Target Style:</span>
                <div className="flex flex-wrap items-center gap-1.5 bg-apple-canvas p-1 rounded-xl border border-apple-hairline max-w-full">
                  <button
                    type="button"
                    onClick={() => setTone("viral")}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${
                      tone === "viral"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "text-apple-ink-muted hover:text-apple-ink"
                    }`}
                  >
                    <Flame className="w-3 h-3" />
                    <span>Viral & Punchy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTone("educational")}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${
                      tone === "educational"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "text-apple-ink-muted hover:text-apple-ink"
                    }`}
                  >
                    <BookOpen className="w-3 h-3" />
                    <span>Educational & Clear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTone("storytelling")}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${
                      tone === "storytelling"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "text-apple-ink-muted hover:text-apple-ink"
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>Story-Driven</span>
                  </button>
                </div>
              </div>

              <AppleButton
                variant="primary"
                size="sm"
                isLoading={isGenerating}
                loadingText="Generating..."
                disabled={!topic.trim()}
                onClick={handleGenerate}
                className="bg-purple-600 hover:bg-purple-700 active:bg-purple-800 shadow-sm text-white"
              >
                <Sparkles className="w-3.5 h-3.5 mr-1" />
                <span>{result ? "Regenerate Full Suite" : "Generate Metadata"}</span>
              </AppleButton>
            </div>
          </div>

          {/* Error Message Callout */}
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-800 text-xs flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-2 min-w-0 flex-1">
                <p className="font-semibold leading-relaxed break-words">{errorMessage}</p>
                {suggestSettingsKey && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Link
                      href="/settings"
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-neutral-900 hover:bg-neutral-800 text-white text-[11.5px] font-medium transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Put your own API key in Settings</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Results Workspace */}
          {result && (
            <div className="space-y-6 pt-2 animate-in fade-in duration-300">
              {/* 1. Title Variation Cards */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                    <span>1. Title Variations</span>
                    <span className="text-[10px] text-apple-ink-muted font-normal">
                      (Select the variant that best matches your distribution angle)
                    </span>
                  </label>
                  <span className="text-[11px] text-apple-ink-muted">
                    {activeTitle.length}/100 chars
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Viral */}
                  <div
                    onClick={() => handleTitleSelect("viral")}
                    className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                      selectedTitleType === "viral"
                        ? "bg-purple-50/70 border-purple-500/80 ring-1 ring-purple-500/30 shadow-xs"
                        : "bg-apple-canvas border-apple-hairline hover:border-apple-ink-muted/40"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-purple-700 flex items-center gap-1">
                          <Flame className="w-3 h-3 text-purple-600" />
                          Viral & Punchy
                        </span>
                        {selectedTitleType === "viral" && (
                          <div className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-apple-ink leading-snug">
                        {result.titles.viral}
                      </p>
                    </div>
                    <span className="text-[10px] text-apple-ink-muted mt-2">
                      {result.titles.viral.length} chars
                    </span>
                  </div>

                  {/* Educational */}
                  <div
                    onClick={() => handleTitleSelect("educational")}
                    className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                      selectedTitleType === "educational"
                        ? "bg-purple-50/70 border-purple-500/80 ring-1 ring-purple-500/30 shadow-xs"
                        : "bg-apple-canvas border-apple-hairline hover:border-apple-ink-muted/40"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-700 flex items-center gap-1">
                          <BookOpen className="w-3 h-3 text-blue-600" />
                          Educational & Clear
                        </span>
                        {selectedTitleType === "educational" && (
                          <div className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-apple-ink leading-snug">
                        {result.titles.educational}
                      </p>
                    </div>
                    <span className="text-[10px] text-apple-ink-muted mt-2">
                      {result.titles.educational.length} chars
                    </span>
                  </div>

                  {/* Storytelling */}
                  <div
                    onClick={() => handleTitleSelect("storytelling")}
                    className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between ${
                      selectedTitleType === "storytelling"
                        ? "bg-purple-50/70 border-purple-500/80 ring-1 ring-purple-500/30 shadow-xs"
                        : "bg-apple-canvas border-apple-hairline hover:border-apple-ink-muted/40"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 flex items-center gap-1">
                          <Compass className="w-3 h-3 text-amber-600" />
                          Story-Driven
                        </span>
                        {selectedTitleType === "storytelling" && (
                          <div className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-apple-ink leading-snug">
                        {result.titles.storytelling}
                      </p>
                    </div>
                    <span className="text-[10px] text-apple-ink-muted mt-2">
                      {result.titles.storytelling.length} chars
                    </span>
                  </div>
                </div>

                {/* Inline Title Editor */}
                <input
                  type="text"
                  maxLength={100}
                  value={activeTitle}
                  onChange={(e) => setActiveTitle(e.target.value)}
                  className="w-full bg-apple-canvas text-apple-ink text-[13.5px] border border-apple-hairline rounded-xl px-3.5 py-2 outline-none focus:border-apple-blue-focus transition-all"
                  placeholder="Selected title (you can make direct edits here)"
                />
              </div>

              {/* 2. Description with Chapters Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                    <ListTree className="w-3.5 h-3.5 text-apple-ink-muted" />
                    <span>2. SEO Description & Chapters</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleCopyText(activeDescription, "desc")}
                    className="text-xs text-apple-blue flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    {copiedSection === "desc" ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={activeDescription}
                  onChange={(e) => setActiveDescription(e.target.value)}
                  className="w-full font-mono text-xs bg-apple-canvas text-apple-ink border border-apple-hairline rounded-xl p-3.5 outline-none focus:border-apple-blue-focus leading-relaxed"
                />
              </div>

              {/* 3. Search Tags & Keywords Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-apple-ink-muted" />
                    <span>3. Search Tags ({activeTags.length})</span>
                  </label>
                  <span
                    className={`text-[11px] font-mono ${
                      totalTagChars > 480 ? "text-rose-600 font-semibold" : "text-apple-ink-muted"
                    }`}
                  >
                    {totalTagChars}/500 chars (Strict YouTube Limit)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 p-3 rounded-xl bg-apple-parchment/40 border border-apple-hairline">
                  {activeTags.map((tag, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-apple-canvas border border-apple-hairline text-xs text-apple-ink font-medium"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTags(activeTags.filter((_, i) => i !== idx))}
                        className="text-apple-ink-muted hover:text-rose-600"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* 4. Multi-Platform Hashtags Previews */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-apple-ink uppercase tracking-wider flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5 text-apple-ink-muted" />
                    <span>4. Platform-Optimized Hashtags</span>
                  </label>
                  <div className="flex items-center gap-1 bg-apple-parchment p-0.5 rounded-lg border border-apple-hairline">
                    <button
                      type="button"
                      onClick={() => setActiveHashtagPlatform("youtube")}
                      className={`px-2 py-0.5 text-[11px] rounded-md transition-all font-medium ${
                        activeHashtagPlatform === "youtube"
                          ? "bg-apple-canvas text-apple-ink shadow-xs"
                          : "text-apple-ink-muted"
                      }`}
                    >
                      YouTube
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveHashtagPlatform("instagram")}
                      className={`px-2 py-0.5 text-[11px] rounded-md transition-all font-medium ${
                        activeHashtagPlatform === "instagram"
                          ? "bg-apple-canvas text-apple-ink shadow-xs"
                          : "text-apple-ink-muted"
                      }`}
                    >
                      Instagram Reels
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveHashtagPlatform("facebook")}
                      className={`px-2 py-0.5 text-[11px] rounded-md transition-all font-medium ${
                        activeHashtagPlatform === "facebook"
                          ? "bg-apple-canvas text-apple-ink shadow-xs"
                          : "text-apple-ink-muted"
                      }`}
                    >
                      Facebook
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-apple-canvas border border-apple-hairline text-xs font-mono text-purple-700 flex items-center justify-between">
                  <span>
                    {result.hashtags[activeHashtagPlatform]?.join(" ") || "#video #trending"}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        result.hashtags[activeHashtagPlatform]?.join(" ") || "",
                        "tags"
                      )
                    }
                    className="text-apple-ink-muted hover:text-apple-ink p-1"
                  >
                    {copiedSection === "tags" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Recommended Category Callout */}
              <div className="p-3 rounded-xl bg-purple-50/50 border border-purple-200/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <FolderTree className="w-4 h-4 text-purple-600" />
                  <span className="text-apple-ink font-medium">Recommended YouTube Category:</span>
                  <AppleBadge variant="neutral" className="bg-purple-100 text-purple-800 border-none">
                    Category ID {activeCategoryId}
                  </AppleBadge>
                </div>
                <span className="text-[11px] text-apple-ink-muted">Auto-selected on apply</span>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-apple-hairline bg-apple-canvas/90 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <span className="text-xs text-apple-ink-muted">
            {result ? "Review above fields before applying to form" : "Click Generate to create metadata"}
          </span>
          <div className="flex items-center gap-2.5">
            <AppleButton variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </AppleButton>
            <AppleButton
              variant="primary"
              size="sm"
              disabled={!result || !activeTitle.trim()}
              onClick={handleApply}
              className="bg-apple-blue hover:bg-apple-blue-focus text-white px-5"
            >
              <Check className="w-3.5 h-3.5 mr-1.5" />
              <span>Apply to Video Details</span>
            </AppleButton>
          </div>
        </div>
      </div>
    </div>
  );
};
