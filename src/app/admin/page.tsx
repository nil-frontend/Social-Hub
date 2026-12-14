import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AdminConsole } from "@/components/admin/admin-console";
import { requireAdminUser } from "@/lib/security/access-control";
import { getAdminDashboardDataAction } from "@/app/actions/admin";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    if (auth.status === 401) {
      redirect("/login?redirectTo=/admin");
    }
    if (!auth.accessState?.allowed) {
      redirect("/account-status");
    }
    redirect("/dashboard");
  }

  const res = await getAdminDashboardDataAction();
  if (!res.success || !res.data) {
    return (
      <WorkspaceShell title="Admin Console" subtitle="Access Control">
        <div className="p-6 rounded-[6px] border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {res.error || "Unable to load admin console."}
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell
      title="Admin Console"
      subtitle="User Approvals, IG Tester Queue & Errors/Reports"
    >
      <AdminConsole initialData={res.data} />
    </WorkspaceShell>
  );
}
