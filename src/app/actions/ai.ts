"use server";

import { createClient } from "@/lib/supabase/server";
import {
  resolveGeminiApiKeyWithSource,
  type GeminiKeySource,
} from "@/lib/ai/user-api-key";
import { z } from "zod";
import { parseBody } from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import {
  formatGeminiErrorForUser,
  generateVideoMetadata,
  generateTitleVariants,
  generateTags,
  generateBatchMetadata,
  type GenerateMetadataInput,
  type GeneratedMetadataOutput,
  type BatchMetadataRequestItem,
  type BatchMetadataOutput,
} from "@/lib/ai/gemini-client";

export interface AIActionResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  suggestSettingsKey?: boolean;
  keySource?: GeminiKeySource;
}

const generateMetadataSchema = z.object({
  topicOrSummary: z
    .string()
    .trim()
    .min(1, "Please provide a video topic, title idea, or summary.")
    .max(4000, "Topic or summary must be under 4000 characters."),
  rawTitle: z.string().max(200).optional(),
  tone: z.enum(["viral", "educational", "storytelling"]).optional(),
  durationSeconds: z.number().nonnegative().max(86400).optional(),
  targetPlatforms: z.array(z.enum(["youtube", "facebook", "instagram"])).max(3).optional(),
});

const batchMetadataInputSchema = z.object({
  topicContext: z
    .string()
    .trim()
    .min(1, "Please enter a brief series or topic context for the batch.")
    .max(2000, "Topic context must be under 2000 characters."),
  tone: z.enum(["viral", "educational", "storytelling"]).optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        filename: z.string().max(255),
        currentTitle: z.string().max(200),
      })
    )
    .min(1, "Add at least one video to the queue first.")
    .max(15, "Maximum 15 videos allowed per AI batch."),
});

const regenerateTitlesSchema = z.object({
  topicOrSummary: z
    .string()
    .trim()
    .min(1, "Topic or video summary is required to generate titles.")
    .max(4000, "Topic or summary must be under 4000 characters."),
  tone: z.enum(["viral", "educational", "storytelling"]).default("viral"),
});

const regenerateTagsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required to generate search tags.")
    .max(200, "Title must be under 200 characters."),
  description: z.string().max(5000).optional().default(""),
});

/**
 * Shared guard for AI Server Actions: authenticates approved user, enforces fail-closed
 * per-minute AI limits, resolves personal BYOK or shared operator key, and enforces a
 * daily per-user budget whenever using the shared operator fallback key.
 */
async function authorizeAndResolveGeminiKey(): Promise<
  | { ok: true; apiKey: string; keySource: GeminiKeySource }
  | { ok: false; response: AIActionResponse<never> }
> {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    return {
      ok: false,
      response: {
        success: false,
        error:
          auth.status === 401
            ? "Authentication required. Please sign in to use the AI Content Engine."
            : auth.error,
      },
    };
  }

  const { user } = auth;
  const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${user.id}:ai`);
  if (!rl.allowed) {
    return {
      ok: false,
      response: {
        success: false,
        error: `AI rate limit reached. Please wait ${rl.retryAfterSeconds}s and try again.`,
      },
    };
  }

  const resolvedKey = await resolveGeminiApiKeyWithSource(user.id);
  if (resolvedKey.source === "none" || !resolvedKey.apiKey) {
    return {
      ok: false,
      response: {
        success: false,
        error:
          "No Gemini API key is configured. Add your free Gemini API key in Settings to generate AI metadata.",
        suggestSettingsKey: true,
        keySource: "none",
      },
    };
  }

  if (resolvedKey.source === "app_env") {
    const dailyRl = await checkRateLimit(
      RATE_LIMITS.AI_SHARED_DAILY,
      `user:${user.id}:shared_ai_daily`
    );
    if (!dailyRl.allowed) {
      return {
        ok: false,
        response: {
          success: false,
          error:
            "Daily free AI workspace allowance reached. Connect your own free Gemini API key in Settings to continue with your personal quota.",
          suggestSettingsKey: true,
          keySource: "app_env",
        },
      };
    }
  }

  return { ok: true, apiKey: resolvedKey.apiKey, keySource: resolvedKey.source };
}

/**
 * Server action to generate full video metadata suite using Gemini.
 */
export async function generateVideoMetadataAction(
  input: GenerateMetadataInput
): Promise<AIActionResponse<GeneratedMetadataOutput>> {
  let keySource: GeminiKeySource = "none";
  try {
    const parsed = parseBody(generateMetadataSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const keyAuth = await authorizeAndResolveGeminiKey();
    if (!keyAuth.ok) return keyAuth.response;
    keySource = keyAuth.keySource;

    const metadata = await generateVideoMetadata(parsed.data, keyAuth.apiKey);
    return {
      success: true,
      data: metadata,
    };
  } catch (err: any) {
    console.error("generateVideoMetadataAction error:", err);
    const formatted = formatGeminiErrorForUser(err, keySource);
    return {
      success: false,
      error: formatted.message,
      suggestSettingsKey: formatted.suggestSettingsKey,
      keySource,
    };
  }
}

/**
 * Server action to regenerate alternative title variations.
 */
export async function regenerateTitlesAction(
  topicOrSummary: string,
  tone: "viral" | "educational" | "storytelling" = "viral"
): Promise<AIActionResponse<string[]>> {
  let keySource: GeminiKeySource = "none";
  try {
    const parsed = parseBody(regenerateTitlesSchema, { topicOrSummary, tone });
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const keyAuth = await authorizeAndResolveGeminiKey();
    if (!keyAuth.ok) return keyAuth.response;
    keySource = keyAuth.keySource;

    const titles = await generateTitleVariants(
      parsed.data.topicOrSummary,
      parsed.data.tone,
      keyAuth.apiKey
    );
    return {
      success: true,
      data: titles,
    };
  } catch (err: any) {
    console.error("regenerateTitlesAction error:", err);
    const formatted = formatGeminiErrorForUser(err, keySource);
    return {
      success: false,
      error: formatted.message,
      suggestSettingsKey: formatted.suggestSettingsKey,
      keySource,
    };
  }
}

/**
 * Server action to generate SEO tags under 500 characters.
 */
export async function regenerateTagsAction(
  title: string,
  description: string
): Promise<AIActionResponse<string[]>> {
  let keySource: GeminiKeySource = "none";
  try {
    const parsed = parseBody(regenerateTagsSchema, { title, description });
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const keyAuth = await authorizeAndResolveGeminiKey();
    if (!keyAuth.ok) return keyAuth.response;
    keySource = keyAuth.keySource;

    const tags = await generateTags(
      parsed.data.title,
      parsed.data.description,
      keyAuth.apiKey
    );
    return {
      success: true,
      data: tags,
    };
  } catch (err: any) {
    console.error("regenerateTagsAction error:", err);
    const formatted = formatGeminiErrorForUser(err, keySource);
    return {
      success: false,
      error: formatted.message,
      suggestSettingsKey: formatted.suggestSettingsKey,
      keySource,
    };
  }
}

/**
 * Server action to generate distinct titles, hooks, and focused tags for a batch queue.
 */
export async function generateBatchMetadataAction(input: {
  topicContext: string;
  tone?: "viral" | "educational" | "storytelling";
  items: BatchMetadataRequestItem[];
}): Promise<AIActionResponse<BatchMetadataOutput>> {
  let keySource: GeminiKeySource = "none";
  try {
    const parsed = parseBody(batchMetadataInputSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const keyAuth = await authorizeAndResolveGeminiKey();
    if (!keyAuth.ok) return keyAuth.response;
    keySource = keyAuth.keySource;

    const result = await generateBatchMetadata(parsed.data, keyAuth.apiKey);
    return {
      success: true,
      data: result,
    };
  } catch (err: any) {
    console.error("generateBatchMetadataAction error:", err);
    const formatted = formatGeminiErrorForUser(err, keySource);
    return {
      success: false,
      error: formatted.message,
      suggestSettingsKey: formatted.suggestSettingsKey,
      keySource,
    };
  }
}
