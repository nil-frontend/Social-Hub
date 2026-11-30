import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyCronAuthorization, cleanupStorageIfUnused } from "@/lib/workers/cron-auth";

/**
 * Daily orphan cleanup worker: removes temp storage objects older than 7 days
 * whose publish_tasks are already completed, failed, or cancelled.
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
      .limit(50);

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

    return NextResponse.json({ success: true, cleanedCount });
  } catch (err: any) {
    console.error("[Worker Storage Cleanup] Error:", err);
    return NextResponse.json({ error: err?.message || "Cleanup failed" }, { status: 500 });
  }
}
