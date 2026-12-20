import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { validateSafeStoragePath } from "@/lib/security/url-safety";
import { countUserStorageObjects } from "@/lib/storage/scheduled-cleanup";
import { checkRateLimit, RATE_LIMITS, type RateLimitResult } from "@/lib/rate-limit";

export const MAX_ACTIVE_QUEUED_STORAGE_FILES = 25;

export type SignedUploadServiceResult =
  | {
      ok: true;
      signedUrl: string;
      token: string;
      path: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      rateLimit?: RateLimitResult;
    };

/**
 * Cookie-free signed upload URL generator for temporary scheduled videos.
 * Shared by both browser uploads (`/api/storage/scheduled-upload/sign`) and
 * MCP Bearer-authenticated local bridge uploads (`/api/mcp/upload-sign`).
 */
export async function createScheduledVideoSignedUploadForUser(
  userId: string,
  input: {
    filename: string;
    contentType?: string;
    fileSize?: number;
    draftId?: string | null;
  }
): Promise<SignedUploadServiceResult> {
  const rl = await checkRateLimit(RATE_LIMITS.STORAGE_SIGN, `user:${userId}`);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Rate limit exceeded. Please retry in ${rl.retryAfterSeconds}s.`,
      rateLimit: rl,
    };
  }

  const admin = createAdminClient();

  if (input.draftId) {
    const { data: draft, error: draftErr } = await admin
      .from("video_drafts")
      .select("id")
      .eq("id", input.draftId)
      .eq("user_id", userId)
      .maybeSingle();

    if (draftErr || !draft) {
      return {
        ok: false,
        status: 404,
        error: "Video draft not found or access denied.",
      };
    }
  }

  // Cap active temporary scheduled storage tasks & actual stored objects per user
  const { count: activeCount, error: countErr } = await admin
    .from("publish_tasks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .not("storage_path", "is", null)
    .in("status", ["pending", "scheduled", "uploading", "processing"]);

  if (countErr || activeCount === null) {
    console.error("[Storage Sign] Failed counting active publish_tasks:", countErr);
    return {
      ok: false,
      status: 500,
      error: "Unable to verify scheduled storage quota.",
    };
  }

  const storedCountRes = await countUserStorageObjects(
    admin,
    "scheduled-videos",
    userId
  );
  if (!storedCountRes.ok) {
    console.error("[Storage Sign] Failed counting stored objects:", storedCountRes.error);
    return {
      ok: false,
      status: 500,
      error: "Unable to verify scheduled storage usage.",
    };
  }

  const effectiveCount = Math.max(activeCount, storedCountRes.count);
  if (effectiveCount >= MAX_ACTIVE_QUEUED_STORAGE_FILES) {
    return {
      ok: false,
      status: 429,
      error: `You already have ${effectiveCount} scheduled videos in temporary storage (max ${MAX_ACTIVE_QUEUED_STORAGE_FILES}). Wait for scheduled posts to publish or delete unused drops first.`,
    };
  }

  const ext =
    input.filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
    "mp4";
  const safeExt = ["mp4", "mov", "webm"].includes(ext) ? ext : "mp4";
  const folder = input.draftId || crypto.randomUUID();
  const storagePath = `${userId}/${folder}/${Date.now()}-${crypto
    .randomUUID()
    .slice(0, 8)}.${safeExt}`;

  if (!validateSafeStoragePath(storagePath, userId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid generated storage path.",
    };
  }

  const { data, error } = await admin.storage
    .from("scheduled-videos")
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    console.error("Failed to create signed upload URL:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to generate storage upload URL.",
    };
  }

  return {
    ok: true,
    signedUrl: data.signedUrl,
    token: data.token,
    path: data.path,
  };
}
