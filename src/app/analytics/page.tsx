import Link from "next/link";
import { SubNavFrosted } from "@/components/layout/sub-nav-frosted";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { AppleButton } from "@/components/ui/apple/button";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import { getCrossPlatformAnalyticsAction } from "@/app/actions/analytics";
import { UploadCloud } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const summary = await getCrossPlatformAnalyticsAction("30d");

  return (
    <>
      <SubNavFrosted
        title="Performance Analytics"
        subtitle="Cross-Platform Intelligence & Velocity"
        action={
          <Link href="/upload" prefetch={true}>
            <AppleButton size="sm">
              <UploadCloud className="w-3.5 h-3.5 mr-1" />
              <span>Distribute Video</span>
            </AppleButton>
          </Link>
        }
      />

      <DashboardLayout>
        <AnalyticsView initialSummary={summary} />
      </DashboardLayout>
    </>
  );
}
