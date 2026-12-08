export const DEFAULT_MAX_SINGLE_TAG_CHARS = 60;
export const DEFAULT_MAX_TAG_COUNT = 50;

export interface MergeTagsResult {
  nextTags: string[];
  addedCount: number;
  skippedOverCharLimit: number;
  skippedTooLong: number;
  skippedOverMaxCount: number;
}

/**
 * Cleans an individual raw tag candidate copied from YouTube Studio or typed by hand.
 */
export function cleanSingleTag(rawTag: string): string {
  return rawTag
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits raw comma-, semicolon-, or newline-separated tag text into unique cleaned tags
 * while enforcing YouTube Studio's per-tag (60), count (50), and total character (500) caps.
 */
export function mergeTagsFromRawInput(params: {
  existingTags: string[];
  rawInput: string;
  maxTotalChars?: number;
  maxSingleTagChars?: number;
  maxTags?: number;
}): MergeTagsResult {
  const maxTotalChars = params.maxTotalChars ?? 500;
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
    if (candidateTags.join(",").length > maxTotalChars) {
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
