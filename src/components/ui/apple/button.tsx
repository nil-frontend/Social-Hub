import React from "react";
import { cn } from "@/lib/utils";

export interface AppleButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "utility-dark" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  isLoading?: boolean;
  loadingText?: string;
}

export const AppleButton = React.forwardRef<HTMLButtonElement, AppleButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      loadingText,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const baseStyles =
      "inline-flex items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none active:translate-y-[0.5px] rounded-[4px]";

    const sizeStyles = {
      sm: "min-h-[36px] sm:min-h-0 sm:h-8 px-3 text-[12px] gap-1.5",
      md: "min-h-[40px] sm:min-h-0 sm:h-9 px-3.5 text-[13px] gap-1.5",
      lg: "min-h-[44px] sm:min-h-0 sm:h-10 px-4 text-[14px] gap-2",
    };

    const variantStyles = {
      primary:
        "bg-neutral-900 text-white hover:bg-neutral-800 border border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 shadow-apple-soft",
      secondary:
        "bg-white text-neutral-800 border border-neutral-200 hover:bg-neutral-50 hover:border-neutral-300",
      "utility-dark":
        "bg-neutral-900 text-white hover:bg-neutral-800 border border-neutral-900",
      ghost:
        "bg-transparent text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900",
      danger:
        "bg-rose-600 text-white hover:bg-rose-700 border border-rose-600",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={cn(
          baseStyles,
          sizeStyles[size],
          variantStyles[variant],
          isLoading && "[&_svg:not([data-apple-spinner])]:hidden",
          className
        )}
        {...props}
      >
        {isLoading && (
          <svg
            data-apple-spinner="true"
            aria-hidden="true"
            className="animate-spin h-3.5 w-3.5 shrink-0"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        )}
        {isLoading && loadingText ? <span>{loadingText}</span> : children}
      </button>
    );
  }
);

AppleButton.displayName = "AppleButton";
export const Button = AppleButton;
