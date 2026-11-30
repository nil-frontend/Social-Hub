"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/app/actions/auth";
import { revalidatePath } from "next/cache";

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
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, count: 0, draftIds: [], error: "Unauthorized. Please sign in." };
    }

    if (!items || items.length === 0) {
      return { success: false, count: 0, draftIds: [], error: "No video items provided for batch queue." };
    }

    const supabase = await createClient();

    const inserts = items.map((item) => ({
      user_id: user.id,
      title: item.title || "Untitled Batch Video",
      description: item.description || "",
      tags: item.tags || [],
      category_id: item.categoryId || "22",
      privacy_status: item.privacyStatus || "private",
      made_for_kids: item.madeForKids ?? false,
      scheduled_publish_at: item.scheduledPublishAt,
      original_filename: item.originalFilename || null,
      file_size_bytes: item.fileSizeBytes || null,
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
 * Deletes newly queued batch video drafts when the user clicks Undo on the batch toast.
 */
export async function cancelBatchDraftsAction(draftIds: string[]): Promise<{
  success: boolean;
  deletedCount: number;
  error?: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, deletedCount: 0, error: "Unauthorized. Please sign in." };
    }

    const validIds = Array.from(new Set((draftIds || []).filter(Boolean)));
    if (validIds.length === 0) {
      return { success: false, deletedCount: 0, error: "No batch draft IDs provided to undo." };
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("video_drafts")
      .delete()
      .in("id", validIds)
      .eq("user_id", user.id)
      .select("id");

    if (error) {
      console.error("Error cancelling batch video drafts:", error);
      return { success: false, deletedCount: 0, error: error.message };
    }

    revalidatePath("/calendar");
    revalidatePath("/upload");
    revalidatePath("/dashboard");
    revalidatePath("/history");

    return {
      success: true,
      deletedCount: data?.length || 0,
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
