"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  parseBody,
  uuidSchema,
  youtubePlaylistIdSchema,
} from "@/lib/validation/schemas";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireApprovedUser } from "@/lib/security/access-control";
import { sanitizeSafeHttpUrl, sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import type { BatchDraftPayload, VideoDraft } from "@/types/database";

const saveDraftSchema = z.object({
  id: uuidSchema.optional().nullable(),
  batch_id: uuidSchema.optional().nullable(),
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

const batchDraftItemSchema = z.object({
  title: z.string().trim().min(1).max(150),
  filename: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().nonnegative(),
  hook: z.string().max(300).optional(),
  customDescription: z.string().max(5000).optional(),
  customTags: z.array(z.string().max(60)).max(50).optional(),
  hostedVideoUrl: z
    .string()
    .max(2048)
    .optional()
    .transform((val) => sanitizeSafeHttpsUrl(val) || undefined),
  scheduledAt: z.string().datetime({ offset: true }),
  isCustomTime: z.boolean().optional(),
});

const saveBatchDraftSchema = z.object({
  id: uuidSchema.optional().nullable(),
  title: z.string().trim().min(1, "Batch draft title is required.").max(150),
  description: z.string().max(5000).optional().default(""),
  tags: z.array(z.string().max(60)).max(50).optional().default([]),
  category_id: z.string().max(16).optional().default("22"),
  privacy_status: z.enum(["public", "unlisted", "private"]).optional().default("public"),
  scheduled_publish_at: z.string().datetime({ offset: true }).nullable().optional().default(null),
  original_filename: z.string().max(255).nullable().optional().default(null),
  file_size_bytes: z.number().nonnegative().nullable().optional().default(null),
  batch_payload: z.object({
    startDateTime: z.string().max(64),
    intervalPreset: z.enum(["4h", "8h", "12h", "24h", "48h", "weekly"]),
    batchDefaults: z.object({
      descriptionTemplate: z.string().max(5000),
      defaultTags: z.array(z.string().max(60)).max(50),
      privacyStatus: z.enum(["public", "unlisted", "private"]),
      categoryId: z.string().max(16),
    }),
    selectedChannelIds: z.array(uuidSchema).max(50),
    youtubePlaylistByChannel: z.record(uuidSchema, youtubePlaylistIdSchema).default({}),
    items: z.array(batchDraftItemSchema).min(1).max(15),
  }),
});

/**
 * Saves or updates a single-video draft in Supabase.
 */
export async function saveVideoDraft(
  draft: Partial<VideoDraft> & { title: string }
): Promise<{
  draftId: string | null;
  draft?: VideoDraft | null;
  error: string | null;
  notFound?: boolean;
}> {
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
    const payload: Record<string, unknown> = {
      user_id: user.id,
      draft_type: "single" as const,
      batch_payload: null,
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
    if (clean.batch_id !== undefined) {
      payload.batch_id = clean.batch_id;
    }

    if (clean.id) {
      const { data, error } = await supabase
        .from("video_drafts")
        .update(payload)
        .eq("id", clean.id)
        .eq("user_id", user.id)
        .select("*")
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        return {
          draftId: null,
          draft: null,
          error: "This draft no longer exists. Click Save Draft again to save as a new draft.",
          notFound: true,
        };
      }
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
  } catch (err: unknown) {
    console.error("Error saving video draft:", err instanceof Error ? err.message : err);
    return { draftId: null, draft: null, error: "Could not save draft. Please try again." };
  }
}

/**
 * Saves or updates a complete Bulk Upload session as ONE unified batch draft.
 */
export async function saveBatchDraft(input: {
  id?: string | null;
  title: string;
  description?: string;
  tags?: string[];
  category_id?: string;
  privacy_status?: "public" | "unlisted" | "private";
  scheduled_publish_at?: string | null;
  original_filename?: string | null;
  file_size_bytes?: number | null;
  batch_payload: BatchDraftPayload;
}): Promise<{
  draftId: string | null;
  draft: VideoDraft | null;
  error: string | null;
  notFound?: boolean;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { draftId: null, draft: null, error: auth.error };
    }
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:draft_batch`);
    if (!rl.allowed) {
      return {
        draftId: null,
        draft: null,
        error: `Too many draft saves. Please wait ${rl.retryAfterSeconds}s.`,
      };
    }

    const parsed = parseBody(saveBatchDraftSchema, input);
    if (!parsed.success) {
      return { draftId: null, draft: null, error: parsed.error };
    }

    const clean = parsed.data;
    const payload = {
      user_id: user.id,
      draft_type: "batch" as const,
      batch_payload: clean.batch_payload,
      title: clean.title,
      description: clean.description,
      tags: clean.tags,
      category_id: clean.category_id,
      privacy_status: clean.privacy_status,
      made_for_kids: false,
      scheduled_publish_at: clean.scheduled_publish_at,
      thumbnail_url: null,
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
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        return {
          draftId: null,
          draft: null,
          error: "This batch draft no longer exists. Click Save Batch Draft again to save a new copy.",
          notFound: true,
        };
      }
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
  } catch (err: unknown) {
    console.error("Error saving batch draft:", err instanceof Error ? err.message : err);
    return {
      draftId: null,
      draft: null,
      error: "Could not save batch draft. Please try again.",
    };
  }
}

const ACTIVE_OR_DONE_TASK_STATUSES = new Set([
  "published",
  "scheduled",
  "uploading",
  "processing",
]);

/**
 * Fetches un-published video drafts (both single and unified batch drafts) for the current user.
 * Filters out draft metadata records already linked to scheduled/published tasks.
 */
export async function getVideoDrafts(): Promise<VideoDraft[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];
    const { user } = auth;
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("video_drafts")
      .select("*, publish_tasks(status)")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false });

    if (error) throw error;

    const rows = Array.isArray(data) ? data : [];
    const filtered: VideoDraft[] = [];

    for (const row of rows as Array<
      VideoDraft & { publish_tasks?: Array<{ status: string }> | null }
    >) {
      const tasks = Array.isArray(row.publish_tasks) ? row.publish_tasks : [];
      const alreadyDispatched = tasks.some((t) =>
        ACTIVE_OR_DONE_TASK_STATUSES.has(t.status)
      );
      if (alreadyDispatched) continue;

      const { publish_tasks: _omit, ...draftOnly } = row;
      filtered.push(draftOnly);
    }

    return filtered;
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
