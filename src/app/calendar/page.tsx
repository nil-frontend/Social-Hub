import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleButton } from "@/components/ui/apple/button";
import { CalendarView } from "@/components/calendar/calendar-view";
import { getScheduledDrops } from "@/app/actions/calendar";
import { Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const drops = await getScheduledDrops();

  return (
    <WorkspaceShell
      title="Content Calendar"
      subtitle="Cross-Platform Scheduled Drops"
      action={
        <Link href="/upload" prefetch={true}>
          <AppleButton size="sm">
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule Drop</span>
          </AppleButton>
        </Link>
      }
    >
      <CalendarView initialDrops={drops} />
    </WorkspaceShell>
  );
}
