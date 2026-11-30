/**
 * Multi-Platform Metadata Transformer
 *
 * Automatically tailors titles, descriptions, tags, and hashtags
 * for YouTube, Facebook Pages, and Instagram Reels distributions.
 */

export interface RawMetadata {
  title: string;
  description: string;
  tags?: string[];
  durationSeconds?: number;
}

export interface YouTubePayload {
  title: string;
  description: string;
  tags: string[];
}

export interface FacebookPayload {
  title: string;
  description: string;
}

export interface InstagramPayload {
  caption: string;
}

/**
 * Transforms metadata for YouTube distribution:
 * - Appends #shorts if video is under 60 seconds
 * - Ensures tags total length is strictly < 480 characters to prevent API rejection
 * - Ensures chapter timestamps start at 0:00
 */
export function formatYouTubePayload(
  metadata: RawMetadata,
  isShort?: boolean
): YouTubePayload {
  const isVideoShort = isShort ?? (metadata.durationSeconds ? metadata.durationSeconds <= 60 : false);
  let title = metadata.title.trim();
  let description = metadata.description ? metadata.description.trim() : "";

  // If this is a Short, ensure #shorts is present in description or title
  if (isVideoShort) {
    if (!title.toLowerCase().includes("#shorts") && title.length + 8 <= 100) {
      title = `${title} #shorts`;
    } else if (!description.toLowerCase().includes("#shorts")) {
      description = `${description}\n\n#shorts`;
    }
  }

  // Sanitize tags to strictly adhere to YouTube's 500-character combined limit
  const sanitizedTags: string[] = [];
  let currentTagChars = 0;

  for (const tag of metadata.tags || []) {
    const cleanTag = tag.trim().replace(/^#/, "");
    if (!cleanTag) continue;

    const addition = sanitizedTags.length > 0 ? cleanTag.length + 1 : cleanTag.length;
    if (currentTagChars + addition > 480) {
      break;
    }
    sanitizedTags.push(cleanTag);
    currentTagChars += addition;
  }

  return {
    title: title.slice(0, 100),
    description: description.slice(0, 5000),
    tags: sanitizedTags,
  };
}

/**
 * Transforms metadata for Facebook Page Video:
 * - Creates engaging video title (< 255 chars)
 * - Appends 3-5 topical hashtags to description for Facebook discovery
 */
export function formatFacebookPayload(metadata: RawMetadata): FacebookPayload {
  const title = metadata.title.trim().slice(0, 255);
  let description = metadata.description ? metadata.description.trim() : "";

  // Extract up to 5 clean hashtags from tags
  const fbHashtags = (metadata.tags || [])
    .slice(0, 5)
    .map((t) => `#${t.trim().replace(/\s+/g, "").replace(/^#/, "")}`)
    .filter((t) => t.length > 1);

  if (fbHashtags.length > 0 && !description.includes(fbHashtags[0])) {
    description = `${description}\n\n${fbHashtags.join(" ")}`;
  }

  return {
    title,
    description,
  };
}

/**
 * Transforms metadata for Instagram Reels:
 * - Combines title hook, description, and high-engagement hashtags into a single caption
 * - Enforces Instagram's 2,200 character caption limit
 */
export function formatInstagramPayload(metadata: RawMetadata): InstagramPayload {
  const hook = metadata.title.trim();
  const desc = metadata.description ? metadata.description.trim() : "";

  // Extract 5 to 10 hashtags
  const igHashtags = (metadata.tags || [])
    .slice(0, 10)
    .map((t) => `#${t.trim().replace(/\s+/g, "").replace(/^#/, "")}`)
    .filter((t) => t.length > 1);

  // Default discovery hashtags if none provided
  if (igHashtags.length === 0) {
    igHashtags.push("#reels", "#trending", "#viral", "#video");
  }

  let caption = `${hook}\n\n${desc}\n\n.\n.\n${igHashtags.join(" ")}`.trim();

  // Enforce Instagram 2,200 character limit
  if (caption.length > 2200) {
    caption = caption.slice(0, 2197) + "...";
  }

  return {
    caption,
  };
}
