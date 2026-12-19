import { AppShell } from "@/components/layout/app-shell";
import { AppleCard } from "@/components/ui/apple/card";

export default function BulkScheduledLoading() {
  return (
    <AppShell
      title="Bulk Scheduled Uploads"
      subtitle="Manage, Edit & Reschedule Batch Drops"
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="h-5 w-48 bg-neutral-100 rounded-[4px] animate-pulse" />
            <div className="h-3.5 w-80 bg-neutral-100 rounded-[4px] animate-pulse" />
          </div>
          <div className="h-9 w-52 bg-neutral-100 rounded-[6px] animate-pulse" />
        </div>

        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <AppleCard key={i} variant="canvas" className="p-5">
              <div className="space-y-3">
                <div className="h-5 w-64 bg-neutral-100 rounded-[4px] animate-pulse" />
                <div className="h-3.5 w-72 bg-neutral-100 rounded-[4px] animate-pulse" />
                <div className="h-10 w-full bg-neutral-100 rounded-[4px] animate-pulse" />
              </div>
            </AppleCard>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
