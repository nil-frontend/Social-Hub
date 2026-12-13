import type { BatchDraftItemPayload } from "@/types/database";

export interface BatchDefaultsConfig {
  descriptionTemplate: string;
  defaultTags: string[];
  privacyStatus: "public" | "unlisted" | "private";
  categoryId: string;
}

export interface BatchMetadataPreset {
  id: string;
  name: string;
  config: BatchDefaultsConfig;
  updatedAt: string;
}

export interface BatchItemBase {
  id: string;
  file: File;
  title: string;
  hook?: string;
  customDescription?: string;
  customTags?: string[];
  hostedVideoUrl?: string;
  pendingHostedUrl?: string;
  hostedUrlError?: string | null;
  scheduledAt: string; // ISO 8601
  isCustomTime?: boolean;
}

export const DEFAULT_BATCH_CONFIG: BatchDefaultsConfig = {
  descriptionTemplate: "{{hook}}\n\nFollow for more upcoming episodes.",
  defaultTags: [],
  privacyStatus: "public",
  categoryId: "22",
};

const PRESET_STORAGE_KEY = "social_hub_batch_presets_v1";

/**
 * Strips camera timestamps, social download prefixes, resolution suffixes, and extensions
 * to derive a readable starter title from raw filenames.
 */
export function cleanVideoFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, "");
  const cleaned = withoutExt
    .replace(/^FDownloader\.Net[_\s-]*/i, "")
    .replace(/\b\d{3,4}x\d{3,4}\b/gi, "")
    .replace(/\b(1080p|720p|480p|4k|hd)\b/gi, "")
    .replace(/\((\d+)\)\s*$/g, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const fallback = cleaned || withoutExt;
  return fallback.replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Replaces supported batch template tokens inside a string and collapses empty leading blank lines
 * when {{hook}} is blank.
 */
export function renderBatchTokens(
  template: string,
  ctx: {
    title: string;
    index: number;
    scheduledAt: string;
    filename: string;
    hook?: string;
  }
): string {
  const dateObj = new Date(ctx.scheduledAt);
  const formattedDate = !isNaN(dateObj.getTime())
    ? dateObj.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "";
  const cleanName = ctx.filename.replace(/\.[^/.]+$/, "");

  const rendered = (template || "")
    .replace(/\{\{\s*title\s*\}\}/gi, ctx.title.trim())
    .replace(/\{\{\s*hook\s*\}\}/gi, (ctx.hook || "").trim())
    .replace(/\{\{\s*index\s*\}\}/gi, String(ctx.index + 1))
    .replace(/\{\{\s*date\s*\}\}/gi, formattedDate)
    .replace(/\{\{\s*filename\s*\}\}/gi, cleanName);

  // Clean up leading/trailing newlines if {{hook}} was empty
  return rendered.replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Resolves the final per-item title, description, tags, privacy, and category by combining
 * item overrides with shared batch defaults.
 */
export function resolveBatchItemMetadata(
  item: BatchItemBase,
  index: number,
  defaults: BatchDefaultsConfig
): {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: "public" | "unlisted" | "private";
  categoryId: string;
} {
  const templateToUse =
    item.customDescription !== undefined && item.customDescription.trim().length > 0
      ? item.customDescription
      : defaults.descriptionTemplate;

  const description = renderBatchTokens(templateToUse, {
    title: item.title,
    index,
    scheduledAt: item.scheduledAt,
    filename: item.file.name,
    hook: item.hook,
  });

  // Episode-specific tags first, followed by shared niche tags (deduplicated)
  const combinedTags: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...(item.customTags || []), ...(defaults.defaultTags || [])]) {
    const clean = raw.trim().toLowerCase().replace(/^#/, "");
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    combinedTags.push(clean);
  }

  return {
    title: (item.title.trim() || cleanVideoFilename(item.file.name)).slice(0, 100),
    description: description.slice(0, 5000),
    tags: combinedTags,
    privacyStatus: defaults.privacyStatus,
    categoryId: defaults.categoryId,
  };
}

export function loadBatchPresets(): BatchMetadataPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBatchPreset(name: string, config: BatchDefaultsConfig): BatchMetadataPreset[] {
  if (typeof window === "undefined") return [];
  const existing = loadBatchPresets();
  const cleanName = name.trim();
  const nextItem: BatchMetadataPreset = {
    id: `preset-${Date.now()}`,
    name: cleanName,
    config,
    updatedAt: new Date().toISOString(),
  };

  // Replace preset with matching case-insensitive name if present
  const filtered = existing.filter(
    (p) => p.name.toLowerCase() !== cleanName.toLowerCase()
  );
  const next = [nextItem, ...filtered].slice(0, 12);
  window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function deleteBatchPreset(id: string): BatchMetadataPreset[] {
  if (typeof window === "undefined") return [];
  const next = loadBatchPresets().filter((p) => p.id !== id);
  window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(next));
  return next;
}

/**
 * Matches newly selected local files against saved batch draft items using:
 * 1) exact filename + byte size, 2) case-insensitive filename, 3) identical byte size.
 */
export function matchFilesToBatchDraftItems<
  TFile extends { name: string; size: number }
>(
  files: TFile[],
  pendingItems: BatchDraftItemPayload[]
): {
  matchedEntries: Array<{ file: TFile; draftItem: BatchDraftItemPayload | null }>;
  remainingPending: BatchDraftItemPayload[];
} {
  if (pendingItems.length === 0) {
    return {
      matchedEntries: files.map((file) => ({ file, draftItem: null })),
      remainingPending: [],
    };
  }

  const remaining = [...pendingItems];
  const matchedEntries = files.map((file) => {
    const fileLower = file.name.toLowerCase();

    let matchIdx = remaining.findIndex(
      (item) => item.filename === file.name && item.fileSizeBytes === file.size
    );
    if (matchIdx === -1) {
      matchIdx = remaining.findIndex(
        (item) => item.filename.toLowerCase() === fileLower
      );
    }
    if (matchIdx === -1) {
      matchIdx = remaining.findIndex(
        (item) => item.fileSizeBytes > 0 && item.fileSizeBytes === file.size
      );
    }

    if (matchIdx !== -1) {
      const [draftItem] = remaining.splice(matchIdx, 1);
      return { file, draftItem };
    }
    return { file, draftItem: null };
  });

  return { matchedEntries, remainingPending: remaining };
}
