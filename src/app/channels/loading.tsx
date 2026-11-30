import { AppShell } from "@/components/layout/app-shell";
import { AppleCard } from "@/components/ui/apple/card";

export default function ChannelsLoading() {
  return (
    <AppShell title="Connected Channels" subtitle="Accounts & OAuth">
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="h-5 w-44 bg-neutral-100 rounded-[4px] animate-pulse" />
          <div className="h-3.5 w-72 bg-neutral-100 rounded-[4px] animate-pulse" />
        </div>

        <div className="grid grid-cols-1 gap-3">
          {[1, 2].map((i) => (
            <AppleCard key={i} variant="canvas" className="p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[6px] bg-neutral-100 animate-pulse" />
                <div className="space-y-2">
                  <div className="h-4 w-36 bg-neutral-100 rounded-[4px] animate-pulse" />
                  <div className="h-3 w-24 bg-neutral-100 rounded-[4px] animate-pulse" />
                </div>
              </div>
              <div className="h-8 w-24 bg-neutral-100 rounded-[4px] animate-pulse" />
            </AppleCard>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
