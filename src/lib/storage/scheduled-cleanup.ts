import type { SupabaseClient } from "@supabase/supabase-js";

export interface ListedStorageObject {
  path: string;
  createdAtMs: number;
}

const STORAGE_PAGE_SIZE = 1000;
const STORAGE_REMOVE_BATCH_SIZE = 100;
const MAX_FOLDER_VISITS = 5000;

/**
 * Recursively lists all objects under `rootPrefix` across arbitrarily deep virtual
 * folders with offset pagination, failing closed on any Supabase Storage error.
 */
export async function listBucketObjectsRecursive(
  admin: SupabaseClient,
  bucket: string,
  rootPrefix: string,
  options?: { maxObjects?: number }
): Promise<{ ok: true; objects: ListedStorageObject[] } | { ok: false; error: string }> {
  const maxObjects = options?.maxObjects ?? Number.POSITIVE_INFINITY;
  const objects: ListedStorageObject[] = [];
  const queue: string[] = [rootPrefix];
  const visited = new Set<string>();

  while (queue.length > 0 && visited.size < MAX_FOLDER_VISITS) {
    const prefix = queue.shift()!;
    if (visited.has(prefix)) continue;
    visited.add(prefix);

    let offset = 0;
    while (true) {
      const { data, error } = await admin.storage.from(bucket).list(prefix, {
        limit: STORAGE_PAGE_SIZE,
        offset,
      });

      if (error) {
        return {
          ok: false,
          error: error.message || `Failed to list storage prefix "${prefix}".`,
        };
      }

      const entries = data || [];
      for (const entry of entries) {
        if (!entry.name) continue;
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;

        // In Supabase Storage `.list()`, files have a non-null UUID `id`; virtual folders have `id === null`.
        if (entry.id !== null) {
          const createdMs = entry.created_at ? new Date(entry.created_at).getTime() : 0;
          objects.push({
            path: fullPath,
            createdAtMs: Number.isFinite(createdMs) ? createdMs : 0,
          });
          if (objects.length >= maxObjects) {
            return { ok: true, objects };
          }
        } else {
          queue.push(fullPath);
        }
      }

      if (entries.length < STORAGE_PAGE_SIZE) {
        break;
      }
      offset += entries.length;
    }
  }

  return { ok: true, objects };
}

/**
 * Counts active objects stored under a user's folder prefix in `scheduled-videos`
 * with fail-closed error handling.
 */
export async function countUserStorageObjects(
  admin: SupabaseClient,
  bucket: string,
  userId: string
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const res = await listBucketObjectsRecursive(admin, bucket, userId);
  if (!res.ok) return res;
  return { ok: true, count: res.objects.length };
}

/**
 * Deletes every object stored under `${userId}/...` in `bucket` recursively and
 * fails closed if listing or batch removal returns an error.
 */
export async function deleteUserStorageObjectsStrict(
  admin: SupabaseClient,
  bucket: string,
  userId: string
): Promise<{ ok: true; removedCount: number } | { ok: false; error: string }> {
  const listed = await listBucketObjectsRecursive(admin, bucket, userId);
  if (!listed.ok) {
    return listed;
  }

  const paths = listed.objects.map((o) => o.path);
  let removedCount = 0;

  for (let i = 0; i < paths.length; i += STORAGE_REMOVE_BATCH_SIZE) {
    const batch = paths.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
    const { error } = await admin.storage.from(bucket).remove(batch);
    if (error) {
      return {
        ok: false,
        error: error.message || "Failed to erase stored scheduled media.",
      };
    }
    removedCount += batch.length;
  }

  return { ok: true, removedCount };
}
