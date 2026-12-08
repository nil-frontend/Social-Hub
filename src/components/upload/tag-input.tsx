"use client";

import React, { useState, KeyboardEvent, ClipboardEvent, ChangeEvent } from "react";
import { AppleBadge } from "@/components/ui/apple/badge";
import {
  DEFAULT_MAX_SINGLE_TAG_CHARS,
  mergeTagsFromRawInput,
} from "@/lib/utils/tags";
import { X, Tag as TagIcon } from "lucide-react";

interface TagInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  maxTotalChars?: number;
  disabled?: boolean;
}

export const TagInput: React.FC<TagInputProps> = ({
  tags,
  onChange,
  maxTotalChars = 500,
  disabled = false,
}) => {
  const [inputValue, setInputValue] = useState("");
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const totalCharsUsed = tags.join(",").length;

  const commitRawTags = (rawText: string, clearInput = true) => {
    const result = mergeTagsFromRawInput({
      existingTags: tags,
      rawInput: rawText,
      maxTotalChars,
    });

    if (result.addedCount > 0) {
      onChange(result.nextTags);
    }

    const totalSkipped =
      result.skippedOverCharLimit + result.skippedTooLong + result.skippedOverMaxCount;
    if (totalSkipped > 0) {
      const reasons: string[] = [];
      if (result.skippedOverCharLimit > 0) {
        reasons.push(`${maxTotalChars}-char total limit`);
      }
      if (result.skippedTooLong > 0) {
        reasons.push(`${DEFAULT_MAX_SINGLE_TAG_CHARS}-char single-tag limit`);
      }
      if (result.skippedOverMaxCount > 0) {
        reasons.push("50-tag limit");
      }
      setLimitNotice(
        `Skipped ${totalSkipped} tag${totalSkipped === 1 ? "" : "s"} (${reasons.join(", ")}).`
      );
    } else {
      setLimitNotice(null);
    }

    if (clearInput) {
      setInputValue("");
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;

    // Handle typing or pasting separators (including mobile virtual keyboards)
    if (/[,;\r\n]/.test(val)) {
      const lastSepIdx = Math.max(
        val.lastIndexOf(","),
        val.lastIndexOf(";"),
        val.lastIndexOf("\n"),
        val.lastIndexOf("\r")
      );
      const completedPart = val.slice(0, lastSepIdx + 1);
      const trailingPart = val.slice(lastSepIdx + 1);
      commitRawTags(completedPart, false);
      setInputValue(trailingPart);
      return;
    }

    if (limitNotice) setLimitNotice(null);
    setInputValue(val);
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData("text") || "";
    if (/[,;\r\n]/.test(pasted)) {
      e.preventDefault();
      const combined = inputValue.trim() ? `${inputValue},${pasted}` : pasted;
      commitRawTags(combined, true);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitRawTags(inputValue, true);
    } else if (e.key === "Backspace" && !inputValue && tags.length > 0) {
      setLimitNotice(null);
      onChange(tags.slice(0, -1));
    }
  };

  const removeTag = (indexToRemove: number) => {
    setLimitNotice(null);
    onChange(tags.filter((_, i) => i !== indexToRemove));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-medium text-apple-ink flex items-center gap-1.5">
          <TagIcon className="w-3.5 h-3.5 text-apple-ink-muted" />
          <span>Tags & Keywords</span>
        </label>
        <span
          className={`text-[11px] tabular-nums ${
            totalCharsUsed > maxTotalChars * 0.9
              ? "text-amber-600 font-medium"
              : "text-apple-ink-muted"
          }`}
        >
          {totalCharsUsed}/{maxTotalChars} characters
        </span>
      </div>

      <div
        className={`min-h-[44px] bg-apple-canvas border border-apple-hairline rounded-xl p-2 flex flex-wrap items-center gap-1.5 focus-within:border-apple-blue-focus focus-within:ring-2 focus-within:ring-apple-blue/20 transition-all ${
          disabled ? "opacity-50 pointer-events-none" : ""
        }`}
      >
        {tags.map((tag, index) => (
          <AppleBadge
            key={`${tag}-${index}`}
            variant="neutral"
            size="sm"
            className="pl-2 pr-1.5 py-1 text-[12px] bg-apple-parchment font-normal flex items-center gap-1 max-w-full"
          >
            <span className="break-words">{tag}</span>
            <button
              type="button"
              onClick={() => removeTag(index)}
              className="text-apple-ink-muted hover:text-rose-600 rounded-full p-1 sm:p-0.5 transition-colors cursor-pointer shrink-0"
              title="Remove tag"
              aria-label={`Remove ${tag}`}
            >
              <X className="w-3 h-3" />
            </button>
          </AppleBadge>
        ))}

        <input
          type="text"
          value={inputValue}
          onChange={handleInputChange}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          onBlur={() => inputValue.trim() && commitRawTags(inputValue, true)}
          placeholder={
            tags.length === 0
              ? "Type or paste comma-separated tags from YouTube..."
              : ""
          }
          disabled={disabled || totalCharsUsed >= maxTotalChars}
          className="flex-1 min-w-[140px] bg-transparent text-[14px] text-apple-ink placeholder:text-apple-ink-muted outline-none px-2 py-1"
        />
      </div>

      {limitNotice && (
        <p className="text-[11px] text-amber-700 font-medium">{limitNotice}</p>
      )}

      <p className="text-[11px] text-apple-ink-muted">
        Press <kbd className="px-1 py-0.5 bg-apple-pearl rounded border border-apple-hairline text-[10px]">Enter</kbd> or <kbd className="px-1 py-0.5 bg-apple-pearl rounded border border-apple-hairline text-[10px]">,</kbd> to add, or paste comma-separated tags from YouTube Studio.
      </p>
    </div>
  );
};
