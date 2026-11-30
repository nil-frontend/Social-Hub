import { AppShell } from "@/components/layout/app-shell";
import { AppleCard } from "@/components/ui/apple/card";

export default function HistoryLoading() {
  return (
    <AppShell title="Publish History" subtitle="Distribution Activity & Logs">
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="h-5 w-44 bg-neutral-100 rounded-[4px] animate-pulse" />
          <div className="h-3.5 w-72 bg-neutral-100 rounded-[4px] animate-pulse" />
        </div>

        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <AppleCard key={i} variant="canvas" className="p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 flex-1">
                  <div className="w-9 h-9 rounded-[6px] bg-neutral-100 animate-pulse shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-44 bg-neutral-100 rounded-[4px] animate-pulse" />
                    <div className="h-3 w-64 bg-neutral-100 rounded-[4px] animate-pulse" />
                  </div>
                </div>
                <div className="h-7 w-24 bg-neutral-100 rounded-[4px] animate-pulse shrink-0" />
              </div>
            </AppleCard>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
