import { SubNavFrosted } from "@/components/layout/sub-nav-frosted";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { UploadTabsContainer } from "@/components/upload/upload-tabs-container";
import { getConnectedChannels } from "@/app/actions/channels";

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const channels = await getConnectedChannels();

  return (
    <>
      <SubNavFrosted
        title="Distribute Video"
        subtitle="Multi-Channel Publisher & Batch Queue"
      />

      <DashboardLayout>
        <UploadTabsContainer channels={channels} />
      </DashboardLayout>
    </>
  );
}
