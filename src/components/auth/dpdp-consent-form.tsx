"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { confirmDpdpConsentAction } from "@/app/actions/auth";
import { AppleButton } from "@/components/ui/apple/button";

export const DpdpConsentForm: React.FC = () => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending || isSaved) return;
    setError(null);

    startTransition(async () => {
      try {
        const res = await confirmDpdpConsentAction();
        if (!res.success) {
          const msg = res.error || "Could not save your consent right now. Please try again.";
          setError(msg);
          toast.error(msg);
          return;
        }
        setIsSaved(true);
        toast.success("DPDP consent recorded.");
        router.refresh();
      } catch {
        const msg = "Could not save your consent right now. Please try again.";
        setError(msg);
        toast.error(msg);
      }
    });
  };

  const isBusy = isPending || isSaved;

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {error && (
        <p role="alert" className="text-[11.5px] font-medium text-rose-700">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <AppleButton
          type="submit"
          size="sm"
          isLoading={isBusy}
          loadingText={isSaved ? "Consent saved..." : "Saving consent..."}
          disabled={isBusy}
        >
          Confirm 18+ &amp; DPDP Consent
        </AppleButton>
      </div>
    </form>
  );
};
