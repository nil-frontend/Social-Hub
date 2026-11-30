import React from "react";
import { cn } from "@/lib/utils";

export interface AppleInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  isPill?: boolean;
  error?: string;
}

export const AppleInput = React.forwardRef<HTMLInputElement, AppleInputProps>(
  ({ className, isPill = false, error, ...props }, ref) => {
    void isPill; // Deprecated pill shape under antislop <= 8px rules
    return (
      <div className="w-full">
        <input
          ref={ref}
          className={cn(
            "w-full bg-white text-neutral-900 placeholder:text-neutral-400 text-[13.5px] border border-neutral-200 rounded-[4px] focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10 transition-colors duration-150 outline-none px-3 py-2",
            error && "border-rose-500 focus:border-rose-500 focus:ring-rose-500/15",
            className
          )}
          {...props}
        />
        {error && <p className="mt-1 text-xs text-rose-600 font-normal">{error}</p>}
      </div>
    );
  }
);

AppleInput.displayName = "AppleInput";
export const Input = AppleInput;

export interface AppleTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string;
}

export const AppleTextarea = React.forwardRef<HTMLTextAreaElement, AppleTextareaProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <div className="w-full">
        <textarea
          ref={ref}
          className={cn(
            "w-full bg-white text-neutral-900 placeholder:text-neutral-400 text-[13.5px] border border-neutral-200 rounded-[4px] focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10 transition-colors duration-150 outline-none px-3 py-2.5 resize-y",
            error && "border-rose-500 focus:border-rose-500 focus:ring-rose-500/15",
            className
          )}
          {...props}
        />
        {error && <p className="mt-1 text-xs text-rose-600 font-normal">{error}</p>}
      </div>
    );
  }
);

AppleTextarea.displayName = "AppleTextarea";
export const Textarea = AppleTextarea;
