import { AppShell } from "@/components/layout/app-shell";
import { AppleCard } from "@/components/ui/apple/card";

export default function DashboardLoading() {
  return (
    <AppShell title="Overview" subtitle="Workspace">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <AppleCard key={i} variant="canvas" className="p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-28 bg-neutral-100 rounded-[4px] animate-pulse" />
                <div className="w-4 h-4 bg-neutral-100 rounded-[4px] animate-pulse" />
              </div>
              <div className="h-7 w-14 bg-neutral-100 rounded-[4px] animate-pulse" />
              <div className="h-3 w-36 bg-neutral-100 rounded-[4px] animate-pulse" />
            </AppleCard>
          ))}
        </div>

        <AppleCard variant="canvas" className="p-6 space-y-3">
          <div className="h-4 w-28 bg-neutral-100 rounded-[4px] animate-pulse" />
          <div className="h-6 w-60 bg-neutral-100 rounded-[4px] animate-pulse" />
          <div className="h-4 w-96 max-w-full bg-neutral-100 rounded-[4px] animate-pulse" />
          <div className="flex gap-2.5 pt-2">
            <div className="h-9 w-36 bg-neutral-100 rounded-[4px] animate-pulse" />
            <div className="h-9 w-32 bg-neutral-100 rounded-[4px] animate-pulse" />
          </div>
        </AppleCard>
      </div>
    </AppShell>
  );
}
