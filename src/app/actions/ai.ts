"use server";

import { createClient } from "@/lib/supabase/server";
import { resolveUserGeminiApiKey } from "@/lib/ai/user-api-key";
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

/**
 * Server action to generate full video metadata suite using Gemini 2.0.
 * Requires an authenticated Supabase user.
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

    if (!input.topicOrSummary || input.topicOrSummary.trim().length === 0) {
      return {
        success: false,
        error: "Please provide a video topic, title idea, or summary.",
      };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const metadata = await generateVideoMetadata(input, apiKey);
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

    if (!topicOrSummary?.trim()) {
      return {
        success: false,
        error: "Topic or video summary is required to generate titles.",
      };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const titles = await generateTitleVariants(topicOrSummary, tone, apiKey);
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

    if (!title?.trim()) {
      return {
        success: false,
        error: "Title is required to generate search tags.",
      };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const tags = await generateTags(title, description || "", apiKey);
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

    if (!input.topicContext?.trim()) {
      return {
        success: false,
        error: "Please enter a brief series or topic context for the batch.",
      };
    }

    if (!input.items || input.items.length === 0) {
      return {
        success: false,
        error: "Add at least one video to the queue first.",
      };
    }

    const apiKey = await resolveUserGeminiApiKey(user.id);
    const result = await generateBatchMetadata(input, apiKey);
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
