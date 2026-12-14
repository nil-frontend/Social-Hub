"use client";

import React from "react";
import { usePathname } from "next/navigation";

const WORKSPACE_PREFIXES = [
  "/dashboard",
  "/channels",
  "/upload",
  "/calendar",
  "/analytics",
  "/history",
  "/feedback",
  "/settings",
  "/admin",
];

export const PublicNavGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const isWorkspaceRoute = WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (isWorkspaceRoute) return null;
  return <>{children}</>;
};
