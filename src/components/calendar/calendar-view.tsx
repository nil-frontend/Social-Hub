"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { CalendarHeader } from "@/components/calendar/calendar-header";
import { CalendarGrid } from "@/components/calendar/calendar-grid";
import { RescheduleModal } from "@/components/calendar/reschedule-modal";
import { clearUnqueuedTargetDraftsAction } from "@/app/actions/calendar";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import type { CalendarDrop, CalendarViewMode } from "@/types/calendar";

interface CalendarViewProps {
  initialDrops: CalendarDrop[];
}

export const CalendarView: React.FC<CalendarViewProps> = ({ initialDrops }) => {
  const router = useRouter();
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [platformFilter, setPlatformFilter] = useState<
    "all" | "youtube" | "facebook" | "instagram"
  >("all");

  const [drops, setDrops] = useState<CalendarDrop[]>(initialDrops);
  const [selectedDrop, setSelectedDrop] = useState<CalendarDrop | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isClearingTargetQueue, setIsClearingTargetQueue] = useState(false);

  useEffect(() => {
    setCurrentDate(new Date());
  }, []);

  useEffect(() => {
    setDrops(initialDrops);
  }, [initialDrops]);

  const shiftMonthsSafely = (date: Date, deltaMonths: number): Date => {
    const day = date.getDate();
    const target = new Date(
      date.getFullYear(),
      date.getMonth() + deltaMonths,
      1,
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      date.getMilliseconds()
    );
    const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, maxDay));
    return target;
  };

  // Navigation handlers
  const handlePrev = () => {
    setCurrentDate((prev) => {
      if (viewMode === "month") return shiftMonthsSafely(prev, -1);
      const d = new Date(prev);
      if (viewMode === "week") d.setDate(d.getDate() - 7);
      else d.setDate(d.getDate() - 1);
      return d;
    });
  };

  const handleNext = () => {
    setCurrentDate((prev) => {
      if (viewMode === "month") return shiftMonthsSafely(prev, 1);
      const d = new Date(prev);
      if (viewMode === "week") d.setDate(d.getDate() + 7);
      else d.setDate(d.getDate() + 1);
      return d;
    });
  };

  const handleToday = () => {
    const d = new Date();
    if (viewMode === "week") {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - d.getDay());
    }
    setCurrentDate(d);
  };

  const handleViewModeChange = (mode: CalendarViewMode) => {
    if (mode === "week" && viewMode !== "week") {
      setCurrentDate((prev) => {
        const d = new Date(prev);
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - d.getDay());
        return d;
      });
    }
    setViewMode(mode);
  };

  // Drop selection
  const handleSelectDrop = (drop: CalendarDrop) => {
    setSelectedDrop(drop);
    setIsModalOpen(true);
  };

  // Optimistic Reschedule (scoped strictly to the selected channel drop)
  const handleRescheduled = (dropId: string, _draftId: string, newDateTimeIso: string) => {
    setDrops((prev) =>
      prev.map((d) =>
        d.id === dropId ? { ...d, scheduledAt: newDateTimeIso } : d
      )
    );
  };

  // Optimistic Cancellation (scoped strictly to the selected channel drop)
  const handleCancelled = (dropId: string) => {
    setDrops((prev) => prev.filter((d) => d.id !== dropId));
  };

  // Optimistic Retry Re-queue (flips failed IG task back to scheduled + refreshes server state)
  const handleRetried = (dropId: string) => {
    const soonIso = new Date(Date.now() + 15_000).toISOString();
    setDrops((prev) =>
      prev.map((d) =>
        d.id === dropId
          ? {
              ...d,
              status: "scheduled",
              scheduledAt: soonIso,
              errorMessage: null,
              errorCode: null,
              errorStage: null,
              canRetry: false,
            }
          : d
      )
    );
    router.refresh();
  };

  // Platform Filtering
  const filteredDrops = drops.filter((d) => {
    if (platformFilter === "all") return true;
    return d.platform === platformFilter;
  });

  const counts = {
    all: drops.length,
    youtube: drops.filter((d) => d.platform === "youtube").length,
    facebook: drops.filter((d) => d.platform === "facebook").length,
    instagram: drops.filter((d) => d.platform === "instagram").length,
  };

  const emptyTargetQueueCount = drops.filter((d) => d.channelName === "Target Queue").length;

  const handleClearTargetQueue = async () => {
    setIsClearingTargetQueue(true);
    try {
      const res = await clearUnqueuedTargetDraftsAction();
      if (res.success) {
        setDrops((prev) => prev.filter((d) => d.channelName !== "Target Queue"));
        toast.success(`Cleared ${res.deletedCount} empty drafts.`);
        router.refresh();
      } else {
        toast.error(res.error || "Failed to clear empty drafts.");
      }
    } catch (err) {
      toast.error(formatClientActionError(err, "Failed to clear empty drafts."));
    } finally {
      setIsClearingTargetQueue(false);
    }
  };

  return (
    <div className="space-y-6">
      <CalendarHeader
        currentDate={currentDate}
        onNavigatePrev={handlePrev}
        onNavigateNext={handleNext}
        onNavigateToday={handleToday}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        platformFilter={platformFilter}
        onPlatformFilterChange={setPlatformFilter}
        counts={counts}
        emptyTargetQueueCount={emptyTargetQueueCount}
        onClearTargetQueue={handleClearTargetQueue}
        isClearingTargetQueue={isClearingTargetQueue}
      />

      <CalendarGrid
        currentDate={currentDate}
        drops={filteredDrops}
        viewMode={viewMode}
        onSelectDrop={handleSelectDrop}
        onDateChange={setCurrentDate}
        onSelectDate={(date) => {
          if (viewMode === "month") {
            setCurrentDate(date);
            setViewMode("day");
          }
        }}
      />

      <RescheduleModal
        drop={selectedDrop}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedDrop(null);
        }}
        onRescheduled={handleRescheduled}
        onCancelled={handleCancelled}
        onRetried={handleRetried}
      />
    </div>
  );
};
