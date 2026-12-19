import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { BatchScheduledEditor } from "@/components/history/batch-scheduled-editor";
import { getScheduledBatchByKeyAction } from "@/app/actions/batch-scheduled";
import { ArrowLeft, Layers } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function EditScheduledBatchPage({
  params,
}: {
  params: Promise<{ batchId: string }>;
}) {
  const { batchId } = await params;
  let decodedKey = batchId;
  try {
    decodedKey = decodeURIComponent(batchId);
  } catch {
    decodedKey = "";
  }
  const batch = decodedKey ? await getScheduledBatchByKeyAction(decodedKey) : null;

  return (
    <WorkspaceShell
      title="Edit Bulk Scheduled Batch"
      subtitle="Update Metadata, YouTube Thumbnails & Release Times"
      action={
        <Link href="/history/batches">
          <AppleButton variant="secondary" size="sm">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Batches</span>
          </AppleButton>
        </Link>
      }
    >
      {!batch ? (
        <AppleCard variant="canvas" className="p-10 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-[6px] bg-neutral-100 border border-neutral-200 text-neutral-500 flex items-center justify-center mb-3">
            <Layers className="w-5 h-5" />
          </div>
          <h3 className="text-[16px] font-semibold text-neutral-900 mb-1">
            Batch not found
          </h3>
          <p className="text-[13px] text-neutral-500 max-w-md mb-5">
            This bulk upload batch may have been cancelled or belongs to another account.
          </p>
          <Link href="/history/batches">
            <AppleButton variant="secondary" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Bulk Scheduled</span>
            </AppleButton>
          </Link>
        </AppleCard>
      ) : (
        <BatchScheduledEditor initialBatch={batch} />
      )}
    </WorkspaceShell>
  );
}
