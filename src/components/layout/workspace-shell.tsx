import React from "react";
import { redirect } from "next/navigation";
import { getUserAccessState } from "@/lib/security/access-control";
import { AppShell } from "@/components/layout/app-shell";

interface WorkspaceShellProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = async ({
  title,
  subtitle,
  action,
  children,
}) => {
  const { user, accessState } = await getUserAccessState();

  if (!user || !accessState) {
    redirect("/login");
  }

  if (!accessState.allowed) {
    redirect("/account-status");
  }

  const userInfo = user
    ? {
        email: user.email || "",
        displayName:
          user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email?.split("@")[0] ||
          "Creator",
        avatarUrl:
          user.user_metadata?.avatar_url || user.user_metadata?.picture || undefined,
      }
    : null;

  return (
    <AppShell
      title={title}
      subtitle={subtitle}
      action={action}
      isAdmin={Boolean(accessState?.isAdmin)}
      user={userInfo}
    >
      {children}
    </AppShell>
  );
};
