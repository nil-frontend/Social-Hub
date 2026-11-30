import React from "react";
import { cn } from "@/lib/utils";

export interface AppleCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "canvas" | "parchment" | "dark" | "utility";
  hasHover?: boolean;
}

export const AppleCard = React.forwardRef<HTMLDivElement, AppleCardProps>(
  ({ className, variant = "canvas", hasHover = false, children, ...props }, ref) => {
    const baseStyles = "rounded-[6px] transition-colors duration-150 overflow-hidden";

    const variantStyles = {
      canvas: "bg-white border border-neutral-200 text-neutral-900 shadow-apple-soft",
      parchment: "bg-neutral-50 border border-neutral-200/80 text-neutral-900",
      dark: "bg-neutral-900 border border-neutral-800 text-white",
      utility: "bg-white border border-neutral-200 shadow-apple-soft text-neutral-900",
    };

    const hoverStyles = hasHover
      ? "hover:border-neutral-300"
      : "";

    return (
      <div
        ref={ref}
        className={cn(baseStyles, variantStyles[variant], hoverStyles, className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);

AppleCard.displayName = "AppleCard";
export const Card = AppleCard;
