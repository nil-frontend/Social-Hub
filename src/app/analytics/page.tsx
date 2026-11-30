import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleButton } from "@/components/ui/apple/button";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import { getCrossPlatformAnalyticsAction } from "@/app/actions/analytics";
import { UploadCloud } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const summary = await getCrossPlatformAnalyticsAction("30d");

  return (
    <WorkspaceShell
      title="Performance Analytics"
      subtitle="Cross-Platform Velocity"
      action={
        <Link href="/upload" prefetch={true}>
          <AppleButton size="sm">
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Distribute Video</span>
          </AppleButton>
        </Link>
      }
    >
      <AnalyticsView initialSummary={summary} />
    </WorkspaceShell>
  );
}
