"use server";

import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { cancelScheduledDropAction } from "@/app/actions/calendar";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseBody, uuidSchema } from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export interface BatchDraftItem {
  title: string;
  description?: string;
  tags?: string[];
  categoryId?: string;
  privacyStatus?: "public" | "unlisted" | "private";
  madeForKids?: boolean;
  scheduledPublishAt: string; // ISO 8601
  originalFilename?: string;
  fileSizeBytes?: number;
}

const batchDraftItemSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().max(5000).optional().default(""),
  tags: z.array(z.string().max(60)).max(50).optional().default([]),
  categoryId: z.string().max(16).optional().default("22"),
  privacyStatus: z.enum(["public", "unlisted", "private"]).optional().default("private"),
  madeForKids: z.boolean().optional().default(false),
  scheduledPublishAt: z.string().datetime({ offset: true }),
  originalFilename: z.string().max(255).optional(),
  fileSizeBytes: z.number().nonnegative().optional(),
});

const batchDraftListSchema = z
  .array(batchDraftItemSchema)
  .min(1, "No video items provided for batch queue.")
  .max(15, "Maximum 15 videos allowed per batch.");

const cancelBatchIdsSchema = z
  .array(uuidSchema)
  .min(1, "No batch draft IDs provided to undo.")
  .max(15, "Maximum 15 batch draft IDs allowed per request.");

/**
 * Saves multiple video drafts simultaneously into Supabase with staggered release schedules.
 */
export async function saveBatchVideoDrafts(items: BatchDraftItem[]): Promise<{
  success: boolean;
  count: number;
  draftIds: string[];
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, count: 0, draftIds: [], error: auth.error };
    }
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:batch`);
    if (!rl.allowed) {
      return {
        success: false,
        count: 0,
        draftIds: [],
        error: `Rate limit reached. Please wait ${rl.retryAfterSeconds}s before saving another batch.`,
      };
    }

    const parsed = parseBody(batchDraftListSchema, items);
    if (!parsed.success) {
      return { success: false, count: 0, draftIds: [], error: parsed.error };
    }

    const supabase = await createClient();

    const inserts = parsed.data.map((item) => ({
      user_id: user.id,
      title: item.title || "Untitled Batch Video",
      description: item.description,
      tags: item.tags,
      category_id: item.categoryId,
      privacy_status: item.privacyStatus,
      made_for_kids: item.madeForKids,
      scheduled_publish_at: item.scheduledPublishAt,
      original_filename: item.originalFilename || null,
      file_size_bytes: item.fileSizeBytes ?? null,
    }));

    const { data, error } = await supabase
      .from("video_drafts")
      .insert(inserts)
      .select("id");

    if (error) {
      console.error("Error inserting batch drafts:", error);
      return { success: false, count: 0, draftIds: [], error: error.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");
    revalidatePath("/history");

    return {
      success: true,
      count: data?.length || 0,
      draftIds: (data || []).map((d) => d.id),
    };
  } catch (err: any) {
    console.error("Exception in saveBatchVideoDrafts:", err);
    return {
      success: false,
      count: 0,
      draftIds: [],
      error: err?.message || "Failed to process batch queue.",
    };
  }
}

/**
 * Cancels newly scheduled batch video drafts when the user clicks Undo on the batch completion toast.
 */
export async function cancelBatchDraftsAction(draftIds: string[]): Promise<{
  success: boolean;
  deletedCount: number;
  warning?: string;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, deletedCount: 0, error: auth.error };
    }
    const { user } = auth;

    const uniqueIds = Array.from(new Set((draftIds || []).filter(Boolean)));
    const parsed = parseBody(cancelBatchIdsSchema, uniqueIds);
    if (!parsed.success) {
      return { success: false, deletedCount: 0, error: parsed.error };
    }

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:batch_cancel`);
    if (!rl.allowed) {
      return {
        success: false,
        deletedCount: 0,
        error: `Please wait ${rl.retryAfterSeconds}s before cancelling more batch items.`,
      };
    }

    const warnings: string[] = [];
    let cancelledCount = 0;

    for (const draftId of parsed.data) {
      const res = await cancelScheduledDropAction(draftId);
      if (res.success) {
        cancelledCount += 1;
        if (res.warning) warnings.push(res.warning);
      } else if (res.error) {
        warnings.push(res.error);
      }
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");
    revalidatePath("/history");

    if (cancelledCount === 0) {
      return {
        success: false,
        deletedCount: 0,
        error: warnings[0] || "Failed to undo batch schedule.",
      };
    }

    return {
      success: true,
      deletedCount: cancelledCount,
      warning: warnings.length > 0 ? warnings.slice(0, 2).join(" | ") : undefined,
    };
  } catch (err: any) {
    console.error("Exception in cancelBatchDraftsAction:", err);
    return {
      success: false,
      deletedCount: 0,
      error: err?.message || "Failed to undo batch schedule.",
    };
  }
}
