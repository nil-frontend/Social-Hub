"use server";

import { createClient } from "@/lib/supabase/server";
import { resolveUserGeminiApiKey } from "@/lib/ai/user-api-key";
import { z } from "zod";
import { parseBody } from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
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
 * Server action to generate full video metadata suite using Gemini.
 */
export async function generateVideoMetadataAction(
  input: GenerateMetadataInput
): Promise<AIActionResponse<GeneratedMetadataOutput>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: "Authentication required. Please sign in to use the AI Content Engine.",
      };
    }

    const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${user.id}:ai`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `AI rate limit reached. Please wait ${rl.retryAfterSeconds}s and try again.`,
      };
    }

    const parsed = parseBody(generateMetadataSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const metadata = await generateVideoMetadata(parsed.data, apiKey);
    return {
      success: true,
      data: metadata,
    };
  } catch (err: any) {
    console.error("generateVideoMetadataAction error:", err);
    return {
      success: false,
      error:
        err?.message ||
        "An unexpected error occurred while generating metadata with Gemini.",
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
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: "Authentication required.",
      };
    }

    const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${user.id}:ai`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `AI rate limit reached. Please wait ${rl.retryAfterSeconds}s and try again.`,
      };
    }

    const parsed = parseBody(regenerateTitlesSchema, { topicOrSummary, tone });
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const titles = await generateTitleVariants(parsed.data.topicOrSummary, parsed.data.tone, apiKey);
    return {
      success: true,
      data: titles,
    };
  } catch (err: any) {
    console.error("regenerateTitlesAction error:", err);
    return {
      success: false,
      error: err?.message || "Failed to generate title variations.",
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
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: "Authentication required.",
      };
    }

    const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${user.id}:ai`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `AI rate limit reached. Please wait ${rl.retryAfterSeconds}s and try again.`,
      };
    }

    const parsed = parseBody(regenerateTagsSchema, { title, description });
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const tags = await generateTags(parsed.data.title, parsed.data.description, apiKey);
    return {
      success: true,
      data: tags,
    };
  } catch (err: any) {
    console.error("regenerateTagsAction error:", err);
    return {
      success: false,
      error: err?.message || "Failed to generate search tags.",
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
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: "Authentication required. Please sign in to use the AI Content Engine.",
      };
    }

    const rl = await checkRateLimit(RATE_LIMITS.AI_GENERATE, `user:${user.id}:ai`);
    if (!rl.allowed) {
      return {
        success: false,
        error: `AI rate limit reached. Please wait ${rl.retryAfterSeconds}s and try again.`,
      };
    }

    const parsed = parseBody(batchMetadataInputSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const result = await generateBatchMetadata(parsed.data, apiKey);
    return {
      success: true,
      data: result,
    };
  } catch (err: any) {
    console.error("generateBatchMetadataAction error:", err);
    return {
      success: false,
      error: err?.message || "Failed to generate batch metadata with Gemini.",
    };
  }
}
