import { GoogleGenAI } from "@google/genai";

export interface GenerateMetadataInput {
  topicOrSummary: string;
  rawTitle?: string;
  tone?: "viral" | "educational" | "storytelling";
  durationSeconds?: number;
  targetPlatforms?: ("youtube" | "facebook" | "instagram")[];
}

export interface GeneratedMetadataOutput {
  titles: {
    viral: string;
    educational: string;
    storytelling: string;
  };
  selectedTitle: string;
  description: string;
  chapters: { time: string; title: string }[];
  tags: string[];
  hashtags: {
    youtube: string[];
    instagram: string[];
    facebook: string[];
  };
  recommendedCategoryId: string;
}

export interface BatchMetadataRequestItem {
  id: string;
  filename: string;
  currentTitle: string;
}

export interface BatchMetadataGeneratedItem {
  id: string;
  title: string;
  hook: string;
  tags: string[];
}

export interface BatchMetadataOutput {
  items: BatchMetadataGeneratedItem[];
  sharedTags: string[];
}

/**
 * Verified active Gemini model fallback chain (checked against Google Gemini API SDK types):
 * 1. gemini-4-hydrogen       (Primary — Nov 2026 flagship, Free Tier eligible)
 * 2. gemini-3.5-flash-lite   (Fast lightweight Flash-Lite)
 * 3. gemini-3.6-flash        (Balanced stable Flash fallback, Free Tier eligible)
 * 4. gemini-3-flash-preview  (Preview Flash fallback)
 * 5. gemini-3.1-flash-lite   (3.1 Flash-Lite stable fallback)
 */
export const GEMINI_MODEL_CHAIN = [
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
] as const;

const METADATA_JSON_SCHEMA = {
  type: "object",
  properties: {
    titles: {
      type: "object",
      properties: {
        viral: { type: "string" },
        educational: { type: "string" },
        storytelling: { type: "string" },
      },
      required: ["viral", "educational", "storytelling"],
    },
    selectedTitle: { type: "string" },
    description: { type: "string" },
    chapters: {
      type: "array",
      items: {
        type: "object",
        properties: {
          time: { type: "string" },
          title: { type: "string" },
        },
        required: ["time", "title"],
      },
    },
    tags: { type: "array", items: { type: "string" } },
    hashtags: {
      type: "object",
      properties: {
        youtube: { type: "array", items: { type: "string" } },
        instagram: { type: "array", items: { type: "string" } },
        facebook: { type: "array", items: { type: "string" } },
      },
      required: ["youtube", "instagram", "facebook"],
    },
    recommendedCategoryId: { type: "string" },
  },
  required: [
    "titles",
    "selectedTitle",
    "description",
    "chapters",
    "tags",
    "hashtags",
    "recommendedCategoryId",
  ],
};

const TITLES_JSON_SCHEMA = {
  type: "object",
  properties: {
    titles: { type: "array", items: { type: "string" } },
  },
  required: ["titles"],
};

const TAGS_JSON_SCHEMA = {
  type: "object",
  properties: {
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["tags"],
};

const BATCH_METADATA_JSON_SCHEMA = {
  type: "object",
  properties: {
    sharedTags: { type: "array", items: { type: "string" } },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          hook: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
        },
        required: ["id", "title", "hook", "tags"],
      },
    },
  },
  required: ["sharedTags", "items"],
};

function requireGeminiApiKey(apiKeyOverride?: string): string {
  const key = (apiKeyOverride || process.env.GEMINI_API_KEY || "").trim();
  if (!key || key === "placeholder-gemini-api-key") {
    throw new Error(
      "No Gemini API key configured. Add one in Settings → AI Configuration to use AI generation."
    );
  }
  return key;
}

function isAuthError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || 0);
  if (status === 401 || status === 403) return true;
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("invalid api key") ||
    msg.includes("unauthenticated") ||
    msg.includes("permission denied") ||
    msg.includes("leaked")
  );
}

function extractGeminiHttpStatus(err: any): number {
  const direct = Number(err?.status || err?.statusCode || 0);
  if (direct >= 400 && direct < 600) return direct;

  const raw = String(err?.message || "");
  const jsonStart = raw.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const code = Number(parsed?.error?.code || parsed?.code || 0);
      if (code >= 400 && code < 600) return code;
    } catch {
      // Fall through to text match
    }
  }

  const statusMatch = raw.match(/\b(4\d\d|5\d\d)\b/);
  return statusMatch ? Number(statusMatch[1]) : 0;
}

function summarizeGeminiFailureReason(err: unknown): string {
  const status = extractGeminiHttpStatus(err);
  const rawMsg = extractGeminiErrorMessage(err);
  const lower = rawMsg.toLowerCase();

  if (lower.includes("timed out")) {
    return "request timed out";
  }
  if (isAuthError(err)) {
    return status ? `HTTP ${status}: invalid or revoked key` : "invalid or revoked key";
  }
  if (status === 429 || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
    return status ? `HTTP ${status}: quota or rate limit exceeded` : "quota or rate limit exceeded";
  }
  if (status >= 500 && status < 600) {
    return `HTTP ${status}: Google Gemini service error`;
  }
  if (status >= 400 && status < 500) {
    return `HTTP ${status}: request rejected`;
  }
  return rawMsg.length > 110 ? `${rawMsg.slice(0, 107)}...` : rawMsg;
}

/**
 * Formats any Gemini failure (40*, 50*, invalid/expired key, quota, timeout, or missing key)
 * into a clear message prompting the user to add their own free Gemini API key in Settings.
 */
export function formatGeminiErrorForUser(
  err: unknown,
  keySource: "user" | "app_env" | "none"
): { message: string; suggestSettingsKey: boolean } {
  const rawMsg = extractGeminiErrorMessage(err);
  const lower = rawMsg.toLowerCase();

  if (keySource === "none" || lower.includes("no gemini api key configured")) {
    return {
      message:
        "No Gemini API key is configured. Please put your own free Gemini API key in Settings → AI Configuration.",
      suggestSettingsKey: true,
    };
  }

  const reason = summarizeGeminiFailureReason(err);

  if (keySource === "user") {
    return {
      message: `Your personal Gemini API key failed (${reason}). Please check or update your API key in Settings → AI Configuration.`,
      suggestSettingsKey: true,
    };
  }

  return {
    message: `The app's Gemini API key failed (${reason}). Please put your own free Gemini API key in Settings → AI Configuration to continue.`,
    suggestSettingsKey: true,
  };
}
function extractGeminiErrorMessage(err: any): string {
  const raw = String(err?.message || "").trim();
  if (!raw) return "Gemini API request failed.";

  // @google/genai errors sometimes embed JSON body text
  const jsonStart = raw.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const nestedMsg = parsed?.error?.message || parsed?.message;
      if (nestedMsg) return String(nestedMsg);
    } catch {
      // Ignore parse failure and fall back to raw message
    }
  }
  return raw;
}

/**
 * Validates a user-provided Gemini API key live via the Interactions API across
 * the verified active model chain (`GEMINI_MODEL_CHAIN`).
 */
export async function verifyGeminiApiKey(rawKey: string): Promise<{
  valid: boolean;
  model?: string;
  error?: string;
}> {
  const key = rawKey.trim();
  if (!key || key.length < 16 || /\s/.test(key)) {
    return {
      valid: false,
      error: "Invalid API key format. Paste the full Gemini API key without spaces.",
    };
  }

  const ai = new GoogleGenAI({ apiKey: key });
  let lastErrorMsg = "Could not verify the Gemini API key.";

  for (const model of GEMINI_MODEL_CHAIN) {
    try {
      await withGeminiTimeout(
        ai.interactions.create({
          model,
          input: "Reply OK.",
        }),
        12_000
      );
      return { valid: true, model };
    } catch (err: any) {
      lastErrorMsg = extractGeminiErrorMessage(err);
      if (isAuthError(err)) {
        return {
          valid: false,
          error: `Google rejected this key: ${lastErrorMsg}`,
        };
      }
      // Continue down the fallback chain if model access / transient quota failed
    }
  }

  return {
    valid: false,
    error: `Google rejected this key: ${lastErrorMsg}`,
  };
}

/**
 * Generates a complete, platform-optimized video metadata suite using Gemini Interactions API.
 */
export async function generateVideoMetadata(
  input: GenerateMetadataInput,
  apiKeyOverride?: string
): Promise<GeneratedMetadataOutput> {
  const apiKey = requireGeminiApiKey(apiKeyOverride);
  const prompt = buildMetadataPrompt(input);
  const parsed = await runStructuredInteraction<GeneratedMetadataOutput>(
    apiKey,
    prompt,
    METADATA_JSON_SCHEMA
  );

  if (Array.isArray(parsed.tags)) {
    parsed.tags = enforceTagCharacterLimit(parsed.tags);
  }
  return parsed;
}

/**
 * Regenerates 5 distinct video title alternatives given a topic and tone.
 */
export async function generateTitleVariants(
  topicOrSummary: string,
  tone: "viral" | "educational" | "storytelling" = "viral",
  apiKeyOverride?: string
): Promise<string[]> {
  const apiKey = requireGeminiApiKey(apiKeyOverride);

  const prompt = `
Generate 5 distinct high-performing video titles for a video about: "${topicOrSummary}".
Tone: ${tone}.
Each title must be strictly under 100 characters.
Output strictly JSON matching this schema:
{
  "titles": ["Title 1", "Title 2", "Title 3", "Title 4", "Title 5"]
}
`;

  const res = await runStructuredInteraction<{ titles: string[] }>(
    apiKey,
    prompt,
    TITLES_JSON_SCHEMA
  );
  return res.titles || [];
}

/**
 * Regenerates search tags under 500 combined characters.
 */
export async function generateTags(
  title: string,
  description: string,
  apiKeyOverride?: string
): Promise<string[]> {
  const apiKey = requireGeminiApiKey(apiKeyOverride);

  const prompt = `
Generate 15 high-ranking YouTube and Google search tags for a video with:
Title: "${title}"
Description: "${description.slice(0, 500)}"

Rules:
1. Each tag must be 1 to 4 words.
2. The TOTAL combined length of all tags when joined by commas must NOT exceed 450 characters (to stay strictly within YouTube's 500-char limit).
Output strictly JSON:
{
  "tags": ["tag1", "tag2", "tag3"]
}
`;

  const res = await runStructuredInteraction<{ tags: string[] }>(
    apiKey,
    prompt,
    TAGS_JSON_SCHEMA
  );
  return enforceTagCharacterLimit(res.tags || []);
}

/**
 * Generates distinct titles, 1-line hooks, and episode-specific tags for an entire
 * batch upload queue in a single structured Gemini Interactions API request.
 */
export async function generateBatchMetadata(
  input: {
    topicContext: string;
    tone?: "viral" | "educational" | "storytelling";
    items: BatchMetadataRequestItem[];
  },
  apiKeyOverride?: string
): Promise<BatchMetadataOutput> {
  const apiKey = requireGeminiApiKey(apiKeyOverride);

  const itemSummary = input.items
    .map(
      (item, idx) =>
        `${idx + 1}. id="${item.id}" | filename="${item.filename}" | draftTitle="${item.currentTitle}"`
    )
    .join("\n");

  const prompt = `
You are an expert short-form and YouTube content strategist.
Rewrite and optimize metadata for a batch of ${input.items.length} videos so each upload has a distinct, scroll-stopping title, a punchy 1-line hook for the description top fold, and 2-4 focused tags.

Series / Niche Context: "${input.topicContext}"
Preferred Tone: ${input.tone || "viral"}

Queued Videos:
${itemSummary}

Rules:
1. Preserve every exact "id" in the output "items" array.
2. Each "title" must be concise (under 70 characters), clean (strip technical resolution tokens like 1080x1920, FDownloader, file extensions, or duplicate markers like "(1)"), and feel unique per video using clues from filename/draftTitle + the series context.
3. Each "hook" should be 1 crisp engaging sentence (no hashtags) suitable as line 1 of the video description.
4. Each item's "tags" array must contain 2-4 concise episode-specific tags (no # prefix).
5. "sharedTags" must contain 4-6 broad niche tags (no # prefix) applicable to the whole batch.
`;

  const res = await runStructuredInteraction<BatchMetadataOutput>(
    apiKey,
    prompt,
    BATCH_METADATA_JSON_SCHEMA
  );

  const validInputIds = new Set(input.items.map((item) => item.id));

  return {
    sharedTags: (res.sharedTags || [])
      .map((t) => String(t || "").trim().replace(/^#/, ""))
      .filter(Boolean)
      .slice(0, 8),
    items: (res.items || [])
      .filter((item) => validInputIds.has(String(item.id)))
      .map((item) => ({
        id: item.id,
        title: String(item.title || "").trim().slice(0, 100),
        hook: String(item.hook || "").trim().slice(0, 300),
        tags: (item.tags || [])
          .map((t) => String(t || "").trim().replace(/^#/, ""))
          .filter(Boolean)
          .slice(0, 5),
      })),
  };
}

/* -------------------------------------------------------------------------- */
/* Internal Helpers                                                           */
/* -------------------------------------------------------------------------- */

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  return JSON.parse(cleaned) as T;
}

async function withGeminiTimeout<T>(promise: Promise<T>, timeoutMs = 25_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Gemini API request timed out."));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const MAX_FALLBACK_ATTEMPTS = 3;

async function runStructuredInteraction<T>(
  apiKey: string,
  prompt: string,
  schema: Record<string, any>
): Promise<T> {
  const ai = new GoogleGenAI({ apiKey });
  let lastError: Error | null = null;

  for (const model of GEMINI_MODEL_CHAIN.slice(0, MAX_FALLBACK_ATTEMPTS)) {
    try {
      const interaction = await withGeminiTimeout(
        ai.interactions.create({
          model,
          input: prompt,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema,
          },
        }),
        25_000
      );

      const textOutput = interaction.output_text?.trim();
      if (!textOutput) {
        throw new Error(`Gemini (${model}) returned an empty response.`);
      }

      return parseJsonResponse<T>(textOutput);
    } catch (err: any) {
      const msg = extractGeminiErrorMessage(err);
      const status = extractGeminiHttpStatus(err);
      const wrappedError = new Error(msg) as Error & { status?: number };
      if (status) {
        wrappedError.status = status;
      }
      lastError = wrappedError;
      if (isAuthError(err) || status === 400 || err instanceof SyntaxError) {
        throw lastError;
      }
      console.warn(`Gemini model ${model} failed, trying next fallback:`, msg);
    }
  }

  throw lastError || new Error("All Gemini models failed to respond.");
}

function buildMetadataPrompt(input: GenerateMetadataInput): string {
  const durationInfo = input.durationSeconds
    ? `The video duration is ${Math.round(input.durationSeconds)} seconds.`
    : "";

  return `
You are an expert social media growth strategist, YouTube SEO specialist, and viral content consultant.
Generate a complete, high-converting metadata suite for a video with the following context:

Context / Raw Notes / Draft Title: "${input.topicOrSummary}"
${input.rawTitle ? `Current Title Idea: "${input.rawTitle}"` : ""}
${durationInfo}
Preferred Tone: ${input.tone || "viral"}

Requirements:
1. "titles":
   - "viral": Punchy, high curiosity-gap title (under 95 chars).
   - "educational": Search-optimized, clear benefit title (under 95 chars).
   - "storytelling": Intriguing narrative hook title (under 95 chars).
2. "selectedTitle": The single best title based on the preferred tone.
3. "description": A compelling multi-paragraph description.
   - Paragraph 1: Powerful hook that appears before the "Show More" fold.
   - Paragraph 2: Key takeaways and video overview.
   - "TIMESTAMPS:": Structured chapter list starting at "0:00 - Introduction" with realistic time increments.
   - Call to Action: Subscribe, comment question, and social links placeholder.
4. "chapters": Array of chapter objects with "time" (e.g. "0:00", "1:45") and "title".
5. "tags": Array of 12-18 high-intent search tags (total combined length when joined with commas must be <450 chars).
6. "hashtags":
   - "youtube": 3-4 hashtags (include #shorts if duration < 60s).
   - "instagram": 6-8 high-velocity Instagram Reels hashtags.
   - "facebook": 3-5 broad topical hashtags.
7. "recommendedCategoryId": Choose one valid YouTube category ID from this exact list:
   - "1" (Film & Animation), "2" (Autos & Vehicles), "10" (Music), "15" (Pets & Animals), "17" (Sports), "19" (Travel & Events), "20" (Gaming), "22" (People & Blogs), "23" (Comedy), "24" (Entertainment), "25" (News & Politics), "26" (Howto & Style), "27" (Education), "28" (Science & Technology).
`;
}

function enforceTagCharacterLimit(tags: string[]): string[] {
  const result: string[] = [];
  let currentLength = 0;

  for (const tag of tags) {
    const cleanTag = tag.trim().replace(/^#/, "");
    if (!cleanTag) continue;

    // Additional length including comma separator
    const additionalLength = result.length > 0 ? cleanTag.length + 1 : cleanTag.length;
    if (currentLength + additionalLength > 480) {
      break; // Stop to stay strictly below YouTube's 500-char limit
    }

    result.push(cleanTag);
    currentLength += additionalLength;
  }

  return result;
}
