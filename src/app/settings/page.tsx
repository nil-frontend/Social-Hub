import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { SettingsClient } from "@/components/settings/settings-client";
import { getUserSettingsData } from "@/app/actions/settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = await getUserSettingsData();
  if (!settings) {
    redirect("/login?redirectTo=/settings");
  }

  return (
    <WorkspaceShell
      title="Settings"
      subtitle="Account Profile, Security & Gemini AI API Key"
    >
      <SettingsClient initialData={settings} />
    </WorkspaceShell>
  );
}
