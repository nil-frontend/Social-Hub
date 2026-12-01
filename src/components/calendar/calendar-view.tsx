"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { CalendarHeader } from "@/components/calendar/calendar-header";
import { CalendarGrid } from "@/components/calendar/calendar-grid";
import { RescheduleModal } from "@/components/calendar/reschedule-modal";
import { clearUnqueuedTargetDraftsAction } from "@/app/actions/calendar";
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
    setDrops(initialDrops);
  }, [initialDrops]);

  // Navigation handlers
  const handlePrev = () => {
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === "month") d.setMonth(d.getMonth() - 1);
      else if (viewMode === "week") d.setDate(d.getDate() - 7);
      else d.setDate(d.getDate() - 1);
      return d;
    });
  };

  const handleNext = () => {
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === "month") d.setMonth(d.getMonth() + 1);
      else if (viewMode === "week") d.setDate(d.getDate() + 7);
      else d.setDate(d.getDate() + 1);
      return d;
    });
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Drop selection
  const handleSelectDrop = (drop: CalendarDrop) => {
    setSelectedDrop(drop);
    setIsModalOpen(true);
  };

  // Optimistic Reschedule
  const handleRescheduled = (draftId: string, newDateTimeIso: string) => {
    setDrops((prev) =>
      prev.map((d) =>
        d.draftId === draftId ? { ...d, scheduledAt: newDateTimeIso } : d
      )
    );
  };

  // Optimistic Cancellation
  const handleCancelled = (draftId: string) => {
    setDrops((prev) => prev.filter((d) => d.draftId !== draftId));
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
    const res = await clearUnqueuedTargetDraftsAction();
    setIsClearingTargetQueue(false);
    if (res.success) {
      setDrops((prev) => prev.filter((d) => d.channelName !== "Target Queue"));
      toast.success(`Cleared ${res.deletedCount} empty drafts.`);
      router.refresh();
    } else {
      toast.error(res.error || "Failed to clear empty drafts.");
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
        onViewModeChange={setViewMode}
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
      />
    </div>
  );
};
