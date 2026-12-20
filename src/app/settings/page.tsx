import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { SettingsClient } from "@/components/settings/settings-client";
import { getUserSettingsData } from "@/app/actions/settings";
import { listMyMcpTokensAction } from "@/app/actions/mcp-tokens";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, mcpTokens] = await Promise.all([
    getUserSettingsData(),
    listMyMcpTokensAction(),
  ]);
  if (!settings) {
    redirect("/login?redirectTo=/settings");
  }

  return (
    <WorkspaceShell
      title="Settings"
      subtitle="Account Profile, Security, AI Keys & MCP Connections"
    >
      <SettingsClient initialData={settings} initialMcpTokens={mcpTokens} />
    </WorkspaceShell>
  );
}
