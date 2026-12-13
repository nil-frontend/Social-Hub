export const DEFAULT_MAX_SINGLE_TAG_CHARS = 60;
export const DEFAULT_MAX_TAG_COUNT = 50;
export const DEFAULT_MAX_YOUTUBE_TOTAL_CHARS = 500;

export interface MergeTagsResult {
  nextTags: string[];
  addedCount: number;
  skippedOverCharLimit: number;
  skippedTooLong: number;
  skippedOverMaxCount: number;
}

/**
 * Cleans an individual raw tag candidate copied from YouTube Studio or typed by hand.
 * Strips quotes, leading hashtags, prohibited angle brackets (< / >), and control characters.
 */
export function cleanSingleTag(rawTag: string): string {
  return rawTag
    .replace(/[\u0000-\u001f\u007f<>"]/g, "")
    .trim()
    .replace(/^'+|'+$/g, "")
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes YouTube Data API v3 weighted tag budget:
 * each tag containing whitespace is counted as wrapped in quotes (+2 chars),
 * plus 1 comma separator between consecutive tags.
 */
export function calculateYouTubeTagChars(tags: string[]): number {
  let total = 0;
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (!tag) continue;
    if (total > 0) total += 1; // comma separator
    total += tag.includes(" ") ? tag.length + 2 : tag.length;
  }
  return total;
}

/**
 * Deduplicates, cleans, and caps tags cleanly inside YouTube's weighted 500-char limit.
 */
export function sanitizeYouTubeTags(
  rawTags: string[],
  maxTotalChars = 490,
  maxTags = DEFAULT_MAX_TAG_COUNT,
  maxSingleTagChars = DEFAULT_MAX_SINGLE_TAG_CHARS
): string[] {
  const clean: string[] = [];
  const seenLower = new Set<string>();

  for (const raw of rawTags) {
    const tag = cleanSingleTag(raw);
    if (!tag || tag.length > maxSingleTagChars) continue;

    const lower = tag.toLowerCase();
    if (seenLower.has(lower)) continue;
    if (clean.length >= maxTags) break;

    const candidate = [...clean, tag];
    if (calculateYouTubeTagChars(candidate) > maxTotalChars) {
      continue;
    }

    clean.push(tag);
    seenLower.add(lower);
  }

  return clean;
}

/**
 * Splits raw comma-, semicolon-, or newline-separated tag text into unique cleaned tags
 * while enforcing per-tag (60), count (50), and YouTube weighted total character (500) caps.
 */
export function mergeTagsFromRawInput(params: {
  existingTags: string[];
  rawInput: string;
  maxTotalChars?: number;
  maxSingleTagChars?: number;
  maxTags?: number;
}): MergeTagsResult {
  const maxTotalChars = params.maxTotalChars ?? DEFAULT_MAX_YOUTUBE_TOTAL_CHARS;
  const maxSingleTagChars = params.maxSingleTagChars ?? DEFAULT_MAX_SINGLE_TAG_CHARS;
  const maxTags = params.maxTags ?? DEFAULT_MAX_TAG_COUNT;

  const segments = params.rawInput.split(/[,;\r\n]+/);
  const nextTags = [...params.existingTags];
  const seenLower = new Set(nextTags.map((t) => t.toLowerCase()));

  let addedCount = 0;
  let skippedOverCharLimit = 0;
  let skippedTooLong = 0;
  let skippedOverMaxCount = 0;

  for (const segment of segments) {
    const cleaned = cleanSingleTag(segment);
    if (!cleaned) continue;

    if (cleaned.length > maxSingleTagChars) {
      skippedTooLong += 1;
      continue;
    }

    const lower = cleaned.toLowerCase();
    if (seenLower.has(lower)) {
      continue;
    }

    if (nextTags.length >= maxTags) {
      skippedOverMaxCount += 1;
      continue;
    }

    const candidateTags = [...nextTags, cleaned];
    if (calculateYouTubeTagChars(candidateTags) > maxTotalChars) {
      skippedOverCharLimit += 1;
      continue;
    }

    nextTags.push(cleaned);
    seenLower.add(lower);
    addedCount += 1;
  }

  return {
    nextTags,
    addedCount,
    skippedOverCharLimit,
    skippedTooLong,
    skippedOverMaxCount,
  };
}
