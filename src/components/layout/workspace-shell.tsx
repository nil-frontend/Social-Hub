import React from "react";
import { getCurrentUser } from "@/app/actions/auth";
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
  const user = await getCurrentUser();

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
    <AppShell title={title} subtitle={subtitle} action={action} user={userInfo}>
      {children}
    </AppShell>
  );
};
