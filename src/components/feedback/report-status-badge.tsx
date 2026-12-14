import React from "react";
import { AlertCircle, CheckCircle2, Clock, Sparkles } from "lucide-react";
import { AppleBadge } from "@/components/ui/apple/badge";
import type { ErrorReportStatus } from "@/types/database";

const STATUS_UI: Record<
  ErrorReportStatus,
  {
    label: string;
    variant: "neutral" | "warning" | "success" | "facebook";
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  open: { label: "Open", variant: "neutral", Icon: AlertCircle },
  investigating: { label: "Investigating", variant: "warning", Icon: Clock },
  planned: { label: "Planned", variant: "facebook", Icon: Sparkles },
  resolved: { label: "Resolved", variant: "success", Icon: CheckCircle2 },
};

export const ReportStatusBadge: React.FC<{
  status: ErrorReportStatus;
  className?: string;
}> = ({ status, className }) => {
  const { label, variant, Icon } = STATUS_UI[status] ?? STATUS_UI.open;
  return (
    <AppleBadge variant={variant} size="sm" className={className}>
      <Icon className="w-3 h-3" />
      <span>{label}</span>
    </AppleBadge>
  );
};
