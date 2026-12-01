import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";

const ORPHAN_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_ORPHAN_DELETES_PER_RUN = 500;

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
      return NextResponse.json({ error: error.message }, { status: 500 });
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

    // Fail-closed: MUST succeed querying active refs before evaluating orphan storage files
    const { data: activeRefs, error: refsErr } = await admin
      .from("publish_tasks")
      .select("storage_path")
      .not("storage_path", "is", null)
      .in("status", ["pending", "scheduled", "uploading", "processing"]);

    if (refsErr) {
      console.error("[Worker Storage Cleanup] Failed querying active refs; skipping orphan purge:", refsErr);
      return NextResponse.json(
        { error: "Skipped orphan cleanup due to active reference query failure." },
        { status: 500 }
      );
    }

    const activePaths = new Set((activeRefs || []).map((r) => r.storage_path).filter(Boolean));
    const cutoffMs = Date.now() - ORPHAN_MAX_AGE_MS;
    const stalePaths: string[] = [];

    const { data: userFolders, error: listUsersErr } = await admin.storage
      .from("scheduled-videos")
      .list("", { limit: 1000 });

    if (listUsersErr) {
      return NextResponse.json({ error: listUsersErr.message }, { status: 500 });
    }

    for (const uf of userFolders || []) {
      if (!uf.name || stalePaths.length >= MAX_ORPHAN_DELETES_PER_RUN) continue;
      const { data: subFolders } = await admin.storage
        .from("scheduled-videos")
        .list(uf.name, { limit: 1000 });

      for (const sf of subFolders || []) {
        if (!sf.name || stalePaths.length >= MAX_ORPHAN_DELETES_PER_RUN) continue;
        const folderPath = `${uf.name}/${sf.name}`;
        const { data: files } = await admin.storage
          .from("scheduled-videos")
          .list(folderPath, { limit: 1000 });

        for (const f of files || []) {
          if (!f.name || f.id === null || stalePaths.length >= MAX_ORPHAN_DELETES_PER_RUN) continue;
          const objectPath = `${folderPath}/${f.name}`;
          const createdMs = f.created_at ? new Date(f.created_at).getTime() : 0;
          if (!activePaths.has(objectPath) && createdMs > 0 && createdMs < cutoffMs) {
            stalePaths.push(objectPath);
          }
        }
      }
    }

    let orphanCount = 0;
    for (let i = 0; i < stalePaths.length; i += 100) {
      const batch = stalePaths.slice(i, i + 100);
      const { error: removeErr } = await admin.storage.from("scheduled-videos").remove(batch);
      if (!removeErr) {
        orphanCount += batch.length;
      }
    }

    return NextResponse.json({ success: true, cleanedCount, orphanCount });
  } catch (err: any) {
    console.error("[Worker Storage Cleanup] Error:", err);
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
