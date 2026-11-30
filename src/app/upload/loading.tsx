import { AppShell } from "@/components/layout/app-shell";
import { AppleCard } from "@/components/ui/apple/card";

export default function UploadLoading() {
  return (
    <AppShell title="Distribute Video" subtitle="Multi-Channel Publisher & Batch Queue">
      <div className="space-y-6">
        <div className="h-9 w-64 bg-neutral-100 rounded-[6px] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <AppleCard variant="canvas" className="lg:col-span-2 p-6 space-y-4">
            <div className="h-5 w-44 bg-neutral-100 rounded-[4px] animate-pulse" />
            <div className="h-52 w-full bg-neutral-50 rounded-[8px] animate-pulse border border-neutral-200" />
            <div className="h-10 w-full bg-neutral-100 rounded-[4px] animate-pulse" />
          </AppleCard>
          <AppleCard variant="canvas" className="p-6 space-y-3">
            <div className="h-5 w-32 bg-neutral-100 rounded-[4px] animate-pulse" />
            <div className="h-12 w-full bg-neutral-100 rounded-[4px] animate-pulse" />
            <div className="h-10 w-full bg-neutral-100 rounded-[4px] animate-pulse" />
          </AppleCard>
        </div>
      </div>
    </AppShell>
  );
}
