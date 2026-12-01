import crypto from "crypto";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Verifies Authorization: Bearer <CRON_SECRET> using constant-time comparison.
 */
export function verifyCronAuthorization(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    console.error("[Worker Auth] CRON_SECRET is not configured in environment.");
    return false;
  }

  const authHeader = request.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim();

  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Deletes a file from the 'scheduled-videos' bucket ONLY if no other active task references it.
 */
export async function cleanupStorageIfUnused(
  admin: SupabaseClient,
  storagePath: string | null | undefined,
  excludeTaskId?: string
): Promise<void> {
  if (!storagePath) return;

  try {
    let query = admin
      .from("publish_tasks")
      .select("id", { count: "exact", head: true })
      .eq("storage_path", storagePath)
      .in("status", ["pending", "scheduled", "uploading", "processing"]);

    if (excludeTaskId) {
      query = query.neq("id", excludeTaskId);
    }

    const { count, error: countError } = await query;

    if (countError) {
      console.warn(`[Storage Cleanup] Ref count query failed for ${storagePath}; preserving object:`, countError.message);
      return;
    }

    if ((count ?? 0) === 0) {
      const { error } = await admin.storage
        .from("scheduled-videos")
        .remove([storagePath]);

      if (error) {
        console.warn(`[Storage Cleanup] Failed to remove ${storagePath}:`, error.message);
      } else {
        console.log(`[Storage Cleanup] Removed temp video: ${storagePath}`);
      }
    }
  } catch (err) {
    console.warn(`[Storage Cleanup] Exception checking ${storagePath}:`, err);
  }
}
