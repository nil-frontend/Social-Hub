import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { UploadTabsContainer } from "@/components/upload/upload-tabs-container";
import { getConnectedChannels } from "@/app/actions/channels";
import { getVideoDrafts } from "@/app/actions/drafts";

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const [channels, initialDrafts] = await Promise.all([
    getConnectedChannels(),
    getVideoDrafts(),
  ]);

  return (
    <WorkspaceShell
      title="Distribute Video"
      subtitle="Multi-Channel Publisher & Batch Queue"
    >
      <UploadTabsContainer channels={channels} initialDrafts={initialDrafts} />
    </WorkspaceShell>
  );
}
