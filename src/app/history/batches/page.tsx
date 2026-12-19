import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleButton } from "@/components/ui/apple/button";
import { HistoryViewSwitcher } from "@/components/history/history-view-switcher";
import { BulkScheduledList } from "@/components/history/bulk-scheduled-list";
import { getScheduledBatchesAction } from "@/app/actions/batch-scheduled";
import { UploadCloud } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BulkScheduledBatchesPage() {
  const batches = await getScheduledBatchesAction();

  return (
    <WorkspaceShell
      title="Bulk Scheduled Uploads"
      subtitle="Manage, Edit & Reschedule Batch Drops"
      action={
        <Link href="/upload">
          <AppleButton size="sm">
            <UploadCloud className="w-3.5 h-3.5" />
            <span>New Upload</span>
          </AppleButton>
        </Link>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-neutral-900">
              Bulk Upload Batches
            </h2>
            <p className="text-xs text-neutral-500">
              Inspect live and scheduled batches. Edit titles, descriptions, tags, YouTube thumbnails, or reschedule any video that is not yet live.
            </p>
          </div>
          <HistoryViewSwitcher active="batches" batchCount={batches.length} />
        </div>

        <BulkScheduledList batches={batches} />
      </div>
    </WorkspaceShell>
  );
}
