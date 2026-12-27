import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";
import { listBucketObjectsRecursive } from "@/lib/storage/scheduled-cleanup";

const ORPHAN_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_ORPHAN_DELETES_PER_RUN = 500;
const ACTIVE_REFS_PAGE_SIZE = 1000;
const MAX_ACTIVE_REF_PAGES = 100;

/**
 * Fetches all active `publish_tasks` `storage_path` references with range pagination
 * and completeness verification so PostgREST `db-max-rows` caps cannot cause active
 * scheduled videos to be deleted as orphans.
 */
async function fetchAllActiveStoragePaths(
  admin: ReturnType<typeof createAdminClient>
): Promise<{ ok: true; paths: Set<string> } | { ok: false }> {
  const paths = new Set<string>();
  let totalRowsRead = 0;
  let expectedCount: number | null = null;

  for (let page = 0; page < MAX_ACTIVE_REF_PAGES; page++) {
    const from = page * ACTIVE_REFS_PAGE_SIZE;
    const to = from + ACTIVE_REFS_PAGE_SIZE - 1;

    const query = admin
      .from("publish_tasks")
      .select("storage_path", page === 0 ? { count: "exact" } : undefined)
      .not("storage_path", "is", null)
      .in("status", ["pending", "scheduled", "uploading", "processing"])
      .order("id", { ascending: true })
      .range(from, to);

    const { data, count, error } = await query;
    if (error) {
      console.error("[Worker Storage Cleanup] Failed querying active refs:", error);
      return { ok: false };
    }

    if (page === 0 && typeof count === "number") {
      expectedCount = count;
    }

    const batch = (data as Array<{ storage_path: string | null }> | null) || [];
    for (const row of batch) {
      if (row.storage_path) {
        paths.add(row.storage_path);
      }
    }

    totalRowsRead += batch.length;
    if (batch.length < ACTIVE_REFS_PAGE_SIZE) {
      break;
    }
  }

  if (expectedCount !== null && totalRowsRead < expectedCount) {
    console.error(
      `[Worker Storage Cleanup] Incomplete active reference read (${totalRowsRead}/${expectedCount}); aborting orphan purge.`
    );
    return { ok: false };
  }

  return { ok: true, paths };
}

/**
 * Removes temp storage objects:
 * 1) Completed/failed/cancelled publish_tasks older than 7 days
 * 2) Unreferenced orphan files in `scheduled-videos` older than 2 hours
 */
export async function POST(request: NextRequest) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: "Unauthorized worker call" }, { status: 401 });
  }

  const admin = createAdminClient();

  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data: oldTasks, error } = await admin
      .from("publish_tasks")
      .select("id, storage_path")
      .not("storage_path", "is", null)
      .in("status", ["published", "failed", "cancelled"])
      .lt("created_at", sevenDaysAgo)
      .limit(100);

    if (error) {
      console.error("[Worker Storage Cleanup] Error fetching old tasks:", error);
      return NextResponse.json({ error: "Failed querying old storage tasks." }, { status: 500 });
    }

    let cleanedCount = 0;
    for (const row of oldTasks || []) {
      await cleanupStorageIfUnused(admin, row.storage_path, row.id);
      await admin
        .from("publish_tasks")
        .update({ storage_path: null })
        .eq("id", row.id);
      cleanedCount++;
    }

    // Fail-closed: MUST obtain the complete set of active refs before evaluating orphans
    const activeRes = await fetchAllActiveStoragePaths(admin);
    if (!activeRes.ok) {
      return NextResponse.json(
        { error: "Skipped orphan cleanup due to incomplete active reference query." },
        { status: 500 }
      );
    }

    const pruneMcpRetention = async (): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const results = await Promise.all([
          admin.from("mcp_oauth_codes").delete().lt("expires_at", oneHourAgo),
          admin.from("mcp_oauth_clients").delete().lt("expires_at", nowIso),
          admin.from("mcp_audit_logs").delete().lt("created_at", ninetyDaysAgo),
        ]);
        const errors = results.map((r) => r.error).filter(Boolean);
        if (errors.length > 0) {
          console.warn(
            "[Worker Storage Cleanup] MCP retention prune errors:",
            errors.map((e) => e?.message)
          );
          return false;
        }
        return true;
      } catch (mcpErr) {
        console.warn("[Worker Storage Cleanup] MCP retention prune warning:", mcpErr);
        return false;
      }
    };

    const activePaths = activeRes.paths;
    const cutoffMs = Date.now() - ORPHAN_MAX_AGE_MS;

    const listed = await listBucketObjectsRecursive(admin, "scheduled-videos", "");
    if (!listed.ok) {
      console.error("[Worker Storage Cleanup] Storage list error:", listed.error);
      const mcpPruned = await pruneMcpRetention();
      return NextResponse.json(
        { error: "Failed listing storage objects.", mcpPruned },
        { status: 500 }
      );
    }

    const stalePaths: string[] = [];
    for (const obj of listed.objects) {
      if (stalePaths.length >= MAX_ORPHAN_DELETES_PER_RUN) break;
      if (
        !activePaths.has(obj.path) &&
        obj.createdAtMs > 0 &&
        obj.createdAtMs < cutoffMs
      ) {
        stalePaths.push(obj.path);
      }
    }

    let orphanCount = 0;
    for (let i = 0; i < stalePaths.length; i += 100) {
      const batch = stalePaths.slice(i, i + 100);
      const { error: removeErr } = await admin.storage.from("scheduled-videos").remove(batch);
      if (!removeErr) {
        orphanCount += batch.length;
      } else {
        console.warn("[Worker Storage Cleanup] Batch remove error:", removeErr);
      }
    }

    const mcpPruned = await pruneMcpRetention();

    return NextResponse.json({ success: true, cleanedCount, orphanCount, mcpPruned });
  } catch (err: any) {
    console.error("[Worker Storage Cleanup] Error:", err);
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
