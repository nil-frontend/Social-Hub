"use client";

import React, { useTransition } from "react";
import toast from "react-hot-toast";
import { RotateCcw } from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";
import { retryScheduledTaskAction } from "@/app/actions/tasks";

interface RetryTaskButtonProps {
  taskId: string;
}

export const RetryTaskButton: React.FC<RetryTaskButtonProps> = ({ taskId }) => {
  const [isPending, startTransition] = useTransition();

  const handleRetry = () => {
    startTransition(async () => {
      const res = await retryScheduledTaskAction(taskId);
      if (res.success) {
        toast.success("Task re-queued. It will execute on the next worker tick.");
      } else {
        toast.error(res.error || "Could not retry this task.");
      }
    });
  };

  return (
    <AppleButton
      variant="secondary"
      size="sm"
      onClick={handleRetry}
      isLoading={isPending}
    >
      <RotateCcw className="w-3.5 h-3.5" />
      <span>Retry</span>
    </AppleButton>
  );
};
