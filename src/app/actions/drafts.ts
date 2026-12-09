"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseBody, uuidSchema } from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import { sanitizeSafeHttpUrl } from "@/lib/storage/hosted-url";
import type { VideoDraft } from "@/types/database";

const saveDraftSchema = z.object({
  id: uuidSchema.optional().nullable(),
  title: z.string().trim().min(1, "Draft title is required.").max(150),
  description: z.string().max(5000).optional().default(""),
  tags: z.array(z.string().max(60)).max(50).optional().default([]),
  category_id: z.string().max(16).optional().default("22"),
  privacy_status: z.enum(["public", "unlisted", "private"]).optional().default("private"),
  made_for_kids: z.boolean().optional().default(false),
  scheduled_publish_at: z.string().datetime({ offset: true }).nullable().optional().default(null),
  thumbnail_url: z
    .string()
    .max(1000)
    .nullable()
    .optional()
    .default(null)
    .transform((val) => sanitizeSafeHttpUrl(val)),
  original_filename: z.string().max(255).nullable().optional().default(null),
  file_size_bytes: z.number().nonnegative().nullable().optional().default(null),
});

/**
 * Saves or updates a video draft in Supabase.
 */
export async function saveVideoDraft(
  draft: Partial<VideoDraft> & { title: string }
): Promise<{ draftId: string | null; draft?: VideoDraft | null; error: string | null }> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { draftId: null, error: auth.error };
    }
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:draft`);
    if (!rl.allowed) {
      return {
        draftId: null,
        error: `Too many draft saves. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = parseBody(saveDraftSchema, draft);
    if (!parsed.success) {
      return { draftId: null, error: parsed.error };
    }

    const clean = parsed.data;
    const payload = {
      user_id: user.id,
      title: clean.title,
      description: clean.description,
      tags: clean.tags,
      category_id: clean.category_id,
      privacy_status: clean.privacy_status,
      made_for_kids: clean.made_for_kids,
      scheduled_publish_at: clean.scheduled_publish_at,
      thumbnail_url: clean.thumbnail_url,
      original_filename: clean.original_filename,
      file_size_bytes: clean.file_size_bytes,
      updated_at: new Date().toISOString(),
    };

    if (clean.id) {
      const { data, error } = await supabase
        .from("video_drafts")
        .update(payload)
        .eq("id", clean.id)
        .eq("user_id", user.id)
        .select("*")
        .single();

      if (error) throw error;
      revalidatePath("/upload");
      return {
        draftId: (data as VideoDraft | null)?.id || clean.id,
        draft: (data as VideoDraft | null) || null,
        error: null,
      };
    } else {
      const { data, error } = await supabase
        .from("video_drafts")
        .insert(payload)
        .select("*")
        .single();

      if (error) throw error;
      revalidatePath("/upload");
      return {
        draftId: (data as VideoDraft | null)?.id || null,
        draft: (data as VideoDraft | null) || null,
        error: null,
      };
    }
  } catch (err: any) {
    console.error("Error saving video draft:", err);
    return { draftId: null, draft: null, error: err?.message || "Failed to save draft" };
  }
}

const saveBatchDraftsSchema = z.array(saveDraftSchema).min(1).max(15);

/**
 * Saves a batch of queued video metadata drafts in one validated database insert.
 */
export async function saveBatchVideoDrafts(
  drafts: Array<Partial<VideoDraft> & { title: string }>
): Promise<{ drafts: VideoDraft[]; error: string | null }> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { drafts: [], error: auth.error };
    }
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:draft_batch`);
    if (!rl.allowed) {
      return {
        drafts: [],
        error: `Too many draft saves. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = parseBody(saveBatchDraftsSchema, drafts);
    if (!parsed.success) {
      return { drafts: [], error: parsed.error };
    }

    const now = new Date().toISOString();
    const payloads = parsed.data.map((clean) => ({
      user_id: user.id,
      title: clean.title,
      description: clean.description,
      tags: clean.tags,
      category_id: clean.category_id,
      privacy_status: clean.privacy_status,
      made_for_kids: clean.made_for_kids,
      scheduled_publish_at: clean.scheduled_publish_at,
      thumbnail_url: clean.thumbnail_url,
      original_filename: clean.original_filename,
      file_size_bytes: clean.file_size_bytes,
      updated_at: now,
    }));

    const { data, error } = await supabase
      .from("video_drafts")
      .insert(payloads)
      .select("*");

    if (error) throw error;
    revalidatePath("/upload");
    return { drafts: (data as VideoDraft[]) || [], error: null };
  } catch (err: any) {
    console.error("Error saving batch drafts:", err);
    return { drafts: [], error: err?.message || "Failed to save batch drafts" };
  }
}

/**
 * Fetches all video drafts for the current user.
 */
export async function getVideoDrafts(): Promise<VideoDraft[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];
    const { user } = auth;
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("video_drafts")
      .select("*")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false });

    if (error) throw error;
    return (data as VideoDraft[]) || [];
  } catch (err) {
    console.error("Error fetching video drafts:", err);
    return [];
  }
}

/**
 * Deletes a video draft owned by the current user.
 */
export async function deleteVideoDraft(draftId: string): Promise<boolean> {
  try {
    const parsedId = uuidSchema.safeParse(draftId);
    if (!parsedId.success) return false;

    const auth = await requireApprovedUser();
    if (!auth.ok) return false;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:draft_del`);
    if (!rl.allowed) return false;

    const { error } = await supabase
      .from("video_drafts")
      .delete()
      .eq("id", parsedId.data)
      .eq("user_id", user.id);

    if (error) throw error;
    revalidatePath("/upload");
    return true;
  } catch (err) {
    console.error("Error deleting draft:", err);
    return false;
  }
}
