import React from "react";
import { CheckCircle2, AlertTriangle, AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AlertBannerProps {
  variant?: "success" | "warning" | "error" | "info";
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = "info",
  title,
  children,
  action,
  className,
}) => {
  const styles = {
    success: "bg-emerald-50 border-emerald-200 text-emerald-900",
    warning: "bg-amber-50 border-amber-200 text-amber-900",
    error: "bg-rose-50 border-rose-200 text-rose-900",
    info: "bg-neutral-50 border-neutral-200 text-neutral-800",
  };

  const icons = {
    success: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.65} />,
    warning: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={1.65} />,
    error: <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.65} />,
    info: <Info className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" strokeWidth={1.65} />,
  };

  return (
    <div
      className={cn(
        "p-3.5 rounded-[6px] border text-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-3",
        styles[variant],
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {icons[variant]}
        <div className="min-w-0">
          {title && <p className="font-semibold leading-snug">{title}</p>}
          <div className="leading-snug break-words">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0 flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
};
