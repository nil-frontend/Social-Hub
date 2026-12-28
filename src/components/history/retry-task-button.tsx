"use client";

import React, { useState, useTransition } from "react";
import toast from "react-hot-toast";
import { RotateCcw } from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { retryScheduledTaskAction } from "@/app/actions/tasks";
import { formatClientActionError } from "@/lib/utils/server-action-error";

interface RetryTaskButtonProps {
  taskId: string;
}

export const RetryTaskButton: React.FC<RetryTaskButtonProps> = ({ taskId }) => {
  const [isPending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleConfirmRetry = () => {
    startTransition(async () => {
      try {
        const res = await retryScheduledTaskAction(taskId);
        setConfirmOpen(false);
        if (res.success) {
          toast.success("Task re-queued. It will execute on the next worker tick.");
        } else {
          toast.error(res.error || "Could not retry this task.");
        }
      } catch (err) {
        setConfirmOpen(false);
        toast.error(formatClientActionError(err, "Could not retry this task."));
      }
    });
  };

  return (
    <>
      <AppleButton
        variant="secondary"
        size="sm"
        onClick={() => setConfirmOpen(true)}
        isLoading={isPending}
        loadingText="Retrying..."
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Retry</span>
      </AppleButton>

      <ConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmRetry}
        isLoading={isPending}
        title="Confirm Retry Upload"
        description="This will re-queue the failed video in background storage and publish it automatically on the next worker cycle."
        confirmLabel="Confirm & Re-Queue"
      />
    </>
  );
};
