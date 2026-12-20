import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { UploadTabsContainer } from "@/components/upload/upload-tabs-container";
import { getConnectedChannels } from "@/app/actions/channels";
import { getVideoDrafts } from "@/app/actions/drafts";
import { uuidSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export default async function UploadPage(props: {
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const sp = await props.searchParams;
  const rawDraft = typeof sp?.draft === "string" ? sp.draft.trim() : null;
  const parsedDraft = rawDraft ? uuidSchema.safeParse(rawDraft) : null;
  const requestedDraftId = parsedDraft?.success ? parsedDraft.data : null;

  const [channels, initialDrafts] = await Promise.all([
    getConnectedChannels(),
    getVideoDrafts(),
  ]);

  const matchedDraft = requestedDraftId
    ? initialDrafts.find((d) => d.id === requestedDraftId) ?? null
    : null;

  return (
    <WorkspaceShell
      title="Distribute Video"
      subtitle="Multi-Channel Publisher & Batch Queue"
    >
      <UploadTabsContainer
        channels={channels}
        initialDrafts={initialDrafts}
        initialDraftId={matchedDraft?.id ?? null}
        initialDraftMissing={Boolean(requestedDraftId && !matchedDraft)}
      />
    </WorkspaceShell>
  );
}
