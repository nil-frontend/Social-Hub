"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useMotionValue } from "motion/react";
import { DropCard } from "@/components/calendar/drop-card";
import type { CalendarDrop, CalendarViewMode } from "@/types/calendar";

interface CalendarGridProps {
  currentDate: Date;
  drops: CalendarDrop[];
  viewMode: CalendarViewMode;
  onSelectDrop: (drop: CalendarDrop) => void;
  onSelectDate?: (date: Date) => void;
  onDateChange?: (nextDate: Date) => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SPRING_TRANSITION = {
  type: "spring" as const,
  stiffness: 360,
  damping: 36,
  mass: 0.85,
  restDelta: 0.5,
  restSpeed: 0.5,
};

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function diffCalendarDays(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86400000);
}

function diffCalendarMonths(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rubberBand(value: number, limit: number): number {
  if (limit <= 0) return 0;
  if (value > limit) {
    return limit + (value - limit) * 0.22;
  }
  if (value < -limit) {
    return -limit + (value + limit) * 0.22;
  }
  return value;
}

export const CalendarGrid: React.FC<CalendarGridProps> = ({
  currentDate,
  drops,
  viewMode,
  onSelectDrop,
  onSelectDate,
  onDateChange,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const activeAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [selectedMobileDateKey, setSelectedMobileDateKey] = useState<string | null>(null);
  const hasMountedRef = useRef(false);

  const didDragRef = useRef(false);
  const clearClickGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const justSettledRef = useRef(false);
  const prevAnchorRef = useRef<{ date: Date; viewMode: CalendarViewMode }>({
    date: startOfLocalDay(currentDate),
    viewMode,
  });

  const dragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    baseX: number;
    locked: "none" | "horizontal" | "cancelled";
    viewportWidth: number;
    samples: Array<{ t: number; x: number }>;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    baseX: 0,
    locked: "none",
    viewportWidth: 0,
    samples: [],
  });

  useEffect(() => {
    setIsMounted(true);
    return () => {
      activeAnimRef.current?.stop();
      if (clearClickGuardTimerRef.current) {
        clearTimeout(clearClickGuardTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const prev = prevAnchorRef.current;
    const nextDate = startOfLocalDay(currentDate);
    prevAnchorRef.current = { date: nextDate, viewMode };

    if (!isMounted || !hasMountedRef.current) {
      if (isMounted) {
        hasMountedRef.current = true;
      }
      activeAnimRef.current?.stop();
      activeAnimRef.current = null;
      x.jump(0);
      return;
    }

    if (justSettledRef.current) {
      justSettledRef.current = false;
      activeAnimRef.current?.stop();
      activeAnimRef.current = null;
      x.jump(0);
      return;
    }

    if (prev.viewMode !== viewMode) {
      activeAnimRef.current?.stop();
      activeAnimRef.current = null;
      x.jump(0);
      return;
    }

    const width = viewportRef.current?.clientWidth || 0;
    if (width <= 0) {
      x.jump(0);
      return;
    }

    let startOffset = 0;
    if (viewMode === "week") {
      const dayDiff = diffCalendarDays(prev.date, nextDate);
      if (dayDiff !== 0 && Math.abs(dayDiff) <= 7) {
        startOffset = dayDiff * (width / 7);
      } else if (dayDiff !== 0) {
        startOffset = dayDiff > 0 ? width * 0.35 : -width * 0.35;
      }
    } else if (viewMode === "day") {
      const dayDiff = diffCalendarDays(prev.date, nextDate);
      if (dayDiff === 1 || dayDiff === -1) {
        startOffset = dayDiff * width;
      } else if (dayDiff !== 0) {
        startOffset = dayDiff > 0 ? width * 0.35 : -width * 0.35;
      }
    } else {
      const monthDiff = diffCalendarMonths(prev.date, nextDate);
      if (monthDiff === 1 || monthDiff === -1) {
        startOffset = monthDiff * width;
      } else if (monthDiff !== 0) {
        startOffset = monthDiff > 0 ? width * 0.35 : -width * 0.35;
      }
    }

    if (startOffset === 0) {
      x.jump(0);
      return;
    }

    activeAnimRef.current?.stop();
    x.jump(startOffset);
    activeAnimRef.current = animate(x, 0, {
      ...SPRING_TRANSITION,
      onComplete: () => {
        activeAnimRef.current = null;
        x.jump(0);
      },
    });
  }, [currentDate, viewMode, x, isMounted]);

  const commitDateShift = (shiftAmount: number) => {
    if (!onDateChange || shiftAmount === 0) {
      x.jump(0);
      return;
    }

    let next: Date;
    if (viewMode === "month") {
      const day = currentDate.getDate();
      next = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + shiftAmount,
        1,
        currentDate.getHours(),
        currentDate.getMinutes(),
        currentDate.getSeconds(),
        currentDate.getMilliseconds()
      );
      const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(day, maxDay));
    } else {
      next = new Date(currentDate);
      next.setDate(next.getDate() + shiftAmount);
    }

    justSettledRef.current = true;
    onDateChange(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) {
      return;
    }

    const width = viewportRef.current?.clientWidth || 0;
    if (width <= 0) return;

    activeAnimRef.current?.stop();
    activeAnimRef.current = null;

    const now = performance.now();
    const currentX = x.get();

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: currentX,
      locked: "none",
      viewportWidth: width,
      samples: [{ t: now, x: currentX }],
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId || drag.locked === "cancelled") return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.locked === "none") {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        drag.locked = "cancelled";
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        drag.locked = "horizontal";
        didDragRef.current = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      } else {
        return;
      }
    }

    const nextX = rubberBand(drag.baseX + dx, drag.viewportWidth);
    x.set(nextX);

    const now = performance.now();
    drag.samples.push({ t: now, x: nextX });
    drag.samples = drag.samples.filter((s) => now - s.t <= 110);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;

    const wasHorizontal = drag.locked === "horizontal";
    const width = drag.viewportWidth;
    const samples = drag.samples;

    dragRef.current.pointerId = null;
    dragRef.current.locked = "none";
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    if (wasHorizontal) {
      if (clearClickGuardTimerRef.current) {
        clearTimeout(clearClickGuardTimerRef.current);
      }
      clearClickGuardTimerRef.current = setTimeout(() => {
        didDragRef.current = false;
      }, 60);
    }

    if (!wasHorizontal || width <= 0) return;

    const now = performance.now();
    const recent = samples.filter((s) => now - s.t <= 110);
    let vx = 0; // px / ms
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = last.t - first.t;
      if (dt > 8) {
        vx = clamp((last.x - first.x) / dt, -2.5, 2.5);
      }
    }

    const currentX = x.get();
    const projectedX = currentX + vx * 120;

    let shiftAmount = 0;
    let targetX = 0;

    if (viewMode === "week") {
      const colWidth = width / 7;
      shiftAmount = clamp(-Math.round(projectedX / colWidth), -7, 7);
      if (shiftAmount === 0 && Math.abs(vx) > 0.3 && Math.abs(currentX) > 16) {
        shiftAmount = vx < 0 ? 1 : -1;
      }
      targetX = -shiftAmount * colWidth;
    } else {
      const threshold = width * 0.22;
      if (projectedX <= -threshold) shiftAmount = 1;
      else if (projectedX >= threshold) shiftAmount = -1;
      targetX = -shiftAmount * width;
    }

    activeAnimRef.current?.stop();
    if (Math.abs(targetX - currentX) < 0.5) {
      x.jump(targetX);
      commitDateShift(shiftAmount);
      return;
    }

    activeAnimRef.current = animate(x, targetX, {
      ...SPRING_TRANSITION,
      velocity: vx * 1000,
      onComplete: () => {
        activeAnimRef.current = null;
        if (shiftAmount !== 0) {
          commitDateShift(shiftAmount);
        } else {
          x.jump(0);
        }
      },
    });
  };

  // Helper to format date to YYYY-MM-DD in local time
  const formatLocalDate = (d: Date) => {
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const todayStr = isMounted ? formatLocalDate(new Date()) : "";

  // Group drops by local YYYY-MM-DD strictly on client so SSR UTC never mis-buckets drops
  const dropsByDate = useMemo(() => {
    if (!isMounted) return {};
    const grouped: Record<string, CalendarDrop[]> = {};
    for (const drop of drops) {
      const d = new Date(drop.scheduledAt);
      if (isNaN(d.getTime())) continue;
      const key = formatLocalDate(d);
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(drop);
    }
    return grouped;
  }, [drops, isMounted]);

  const buildMonthCells = (targetMonthDate: Date) => {
    const panelYear = targetMonthDate.getFullYear();
    const panelMonth = targetMonthDate.getMonth();
    const firstDayIndex = new Date(panelYear, panelMonth, 1).getDay();
    const daysInCurrentMonth = new Date(panelYear, panelMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(panelYear, panelMonth, 0).getDate();

    const totalCells = 42;
    const cells = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const cellDate = new Date(panelYear, panelMonth - 1, dayNum);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum,
        isCurrentMonth: false,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    for (let day = 1; day <= daysInCurrentMonth; day++) {
      const cellDate = new Date(panelYear, panelMonth, day);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum: day,
        isCurrentMonth: true,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    const remaining = totalCells - cells.length;
    for (let day = 1; day <= remaining; day++) {
      const cellDate = new Date(panelYear, panelMonth + 1, day);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum: day,
        isCurrentMonth: false,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    return cells;
  };

  /* -------------------------------------------------------------------------- */
  /* Month View Rendering (3-month sliding carousel + mobile agenda)            */
  /* -------------------------------------------------------------------------- */
  const renderMonthPanel = (targetMonthDate: Date) => {
    const panelYear = targetMonthDate.getFullYear();
    const panelMonth = targetMonthDate.getMonth();
    const cells = buildMonthCells(targetMonthDate);

    return (
      <div
        key={`${panelYear}-${panelMonth}`}
        className="w-1/3 shrink-0"
      >
        <div className="grid grid-cols-7 auto-rows-[minmax(120px,auto)] divide-x divide-y divide-apple-hairline">
          {cells.map((cell) => {
            const cellDrops = dropsByDate[cell.dateKey] || [];

            return (
              <div
                key={cell.dateKey}
                onClick={() => onSelectDate?.(cell.date)}
                className={`p-2 flex flex-col justify-between transition-colors min-h-[115px] sm:min-h-[130px] ${
                  cell.isCurrentMonth
                    ? "bg-apple-canvas hover:bg-apple-parchment/30"
                    : "bg-apple-parchment/40 text-apple-ink-muted/60"
                }`}
              >
                {/* Cell Header: Day number & Today badge */}
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    className={`text-xs font-semibold inline-flex items-center justify-center w-6 h-6 rounded-full ${
                      cell.isToday
                        ? "bg-apple-blue text-white shadow-xs"
                        : cell.isCurrentMonth
                        ? "text-apple-ink"
                        : "text-apple-ink-muted/50"
                    }`}
                  >
                    {cell.dayNum}
                  </span>

                  {cellDrops.length > 0 && (
                    <span className="text-[10px] text-apple-ink-muted font-medium pr-1">
                      {cellDrops.length} drop{cellDrops.length !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>

                {/* Drop Cards inside day cell */}
                <div className="space-y-1.5 flex-1 overflow-y-auto max-h-[160px] pr-0.5">
                  {cellDrops.slice(0, 3).map((drop) => (
                    <DropCard key={drop.id} drop={drop} onClick={onSelectDrop} />
                  ))}

                  {cellDrops.length > 3 && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDrop(cellDrops[3]);
                      }}
                      className="text-[10px] text-apple-blue font-semibold text-center py-0.5 rounded-md hover:bg-apple-parchment cursor-pointer"
                    >
                      +{cellDrops.length - 3} more drop{cellDrops.length - 3 !== 1 ? "s" : ""}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderMobileMonthAgenda = (currMonthDate: Date) => {
    const cells = buildMonthCells(currMonthDate);
    const activeCells = cells.filter((c) => c.isCurrentMonth && (dropsByDate[c.dateKey]?.length ?? 0) > 0);
    const visibleDays = selectedMobileDateKey
      ? cells.filter((c) => c.dateKey === selectedMobileDateKey)
      : activeCells;

    return (
      <div className="sm:hidden space-y-3">
        {/* Compact Apple-style monthly dot picker */}
        <div className="border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft">
          <div className="grid grid-cols-7 border-b border-apple-hairline bg-apple-parchment/70 text-center py-2">
            {WEEKDAYS.map((w, idx) => (
              <span
                key={w}
                className={`text-[10.5px] font-semibold tracking-wider uppercase ${
                  idx === 0 || idx === 6 ? "text-apple-ink-muted" : "text-apple-ink"
                }`}
              >
                {w.slice(0, 1)}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-apple-hairline">
            {cells.map((cell) => {
              const cellDrops = dropsByDate[cell.dateKey] || [];
              const isSelected = selectedMobileDateKey === cell.dateKey;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() =>
                    setSelectedMobileDateKey((prev) =>
                      prev === cell.dateKey ? null : cell.dateKey
                    )
                  }
                  className={`min-h-[46px] p-1 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-apple-blue/10"
                      : cell.isCurrentMonth
                      ? "bg-apple-canvas hover:bg-apple-parchment/40"
                      : "bg-apple-parchment/40 text-apple-ink-muted/50"
                  }`}
                >
                  <span
                    className={`text-[12px] font-semibold w-6 h-6 rounded-full flex items-center justify-center tabular-nums ${
                      isSelected
                        ? "bg-apple-blue text-white"
                        : cell.isToday
                        ? "bg-neutral-900 text-white"
                        : cell.isCurrentMonth
                        ? "text-apple-ink"
                        : "text-apple-ink-muted/50"
                    }`}
                  >
                    {cell.dayNum}
                  </span>
                  <div className="flex items-center gap-0.5 h-1.5">
                    {cellDrops.slice(0, 3).map((d) => (
                      <span
                        key={d.id}
                        className={`w-1.5 h-1.5 rounded-full ${
                          d.platform === "youtube"
                            ? "bg-red-500"
                            : d.platform === "facebook"
                            ? "bg-blue-500"
                            : "bg-pink-500"
                        }`}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected day or full-month agenda list */}
        <div className="border border-apple-hairline rounded-2xl bg-apple-canvas shadow-apple-soft p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-apple-hairline pb-2.5">
            <h3 className="text-[13px] font-semibold text-apple-ink">
              {selectedMobileDateKey
                ? new Date(`${selectedMobileDateKey}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })
                : `${currMonthDate.toLocaleDateString("en-US", { month: "long" })} Schedule`}
            </h3>
            {selectedMobileDateKey && (
              <button
                type="button"
                onClick={() => setSelectedMobileDateKey(null)}
                className="text-xs font-medium text-apple-blue hover:underline cursor-pointer"
              >
                Show all month
              </button>
            )}
          </div>

          {visibleDays.length > 0 ? (
            <div className="space-y-3">
              {visibleDays.map((day) => {
                const dayDrops = dropsByDate[day.dateKey] || [];
                return (
                  <div key={day.dateKey} className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-apple-ink-muted">
                      {day.date.toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}{" "}
                      ({dayDrops.length})
                    </p>
                    {dayDrops.length > 0 ? (
                      <div className="space-y-1.5">
                        {dayDrops.map((drop) => (
                          <DropCard key={drop.id} drop={drop} onClick={onSelectDrop} />
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-apple-ink-muted py-2">No drops scheduled for this day.</p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-apple-ink-muted text-center py-6">
              No drops scheduled in this month yet.
            </p>
          )}
        </div>
      </div>
    );
  };

  const renderMonthView = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const prevMonthDate = new Date(year, month - 1, 1);
    const currMonthDate = new Date(year, month, 1);
    const nextMonthDate = new Date(year, month + 1, 1);

    return (
      <>
        {renderMobileMonthAgenda(currMonthDate)}
        <div className="hidden sm:block border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft">
          {/* Static Weekday headers */}
          <div className="grid grid-cols-7 border-b border-apple-hairline bg-apple-parchment/70 text-center py-2.5">
            {WEEKDAYS.map((w, idx) => (
              <span
                key={w}
                className={`text-[11px] font-semibold tracking-wider uppercase ${
                  idx === 0 || idx === 6 ? "text-apple-ink-muted" : "text-apple-ink"
                }`}
              >
                {w}
              </span>
            ))}
          </div>

          {/* Sliding 3-month track */}
          <div className="relative -left-full w-[300%]">
            <motion.div className="flex w-full" style={{ x }}>
              {renderMonthPanel(prevMonthDate)}
              {renderMonthPanel(currMonthDate)}
              {renderMonthPanel(nextMonthDate)}
            </motion.div>
          </div>
        </div>
      </>
    );
  };

  /* -------------------------------------------------------------------------- */
  /* Week View Rendering (21-day continuous sliding strip)                      */
  /* -------------------------------------------------------------------------- */
  const renderWeekView = () => {
    const anchor = startOfLocalDay(currentDate);
    const stripDays = [];
    for (let offset = -7; offset < 14; offset++) {
      const d = new Date(anchor);
      d.setDate(anchor.getDate() + offset);
      const dateKey = formatLocalDate(d);
      stripDays.push({
        date: d,
        dateKey,
        dayName: WEEKDAYS[d.getDay()],
        dayNum: d.getDate(),
        monthLabel:
          d.getDate() === 1
            ? d.toLocaleDateString("en-US", { month: "short" })
            : null,
        isToday: dateKey === todayStr,
      });
    }

    const currentWeekDays = stripDays.slice(7, 14);

    return (
      <>
        {/* Mobile stacked 7-day agenda */}
        <div className="md:hidden border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft divide-y divide-apple-hairline">
          {currentWeekDays.map((col) => {
            const cellDrops = dropsByDate[col.dateKey] || [];
            return (
              <div key={col.dateKey} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold tabular-nums ${
                        col.isToday ? "bg-apple-blue text-white" : "bg-apple-parchment text-apple-ink"
                      }`}
                    >
                      {col.dayNum}
                    </span>
                    <span className="text-xs font-semibold text-apple-ink uppercase">
                      {col.date.toLocaleDateString("en-US", { weekday: "short", month: "short" })}
                    </span>
                  </div>
                  <span className="text-[11px] text-apple-ink-muted">
                    {cellDrops.length > 0 ? `${cellDrops.length} drop${cellDrops.length !== 1 ? "s" : ""}` : "No drops"}
                  </span>
                </div>
                {cellDrops.length > 0 && (
                  <div className="space-y-1.5">
                    {cellDrops.map((drop) => (
                      <DropCard key={drop.id} drop={drop} onClick={onSelectDrop} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop/tablet 7-column continuous sliding strip */}
        <div className="hidden md:block border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft">
          <div className="relative -left-full w-[300%]">
            <motion.div className="flex w-full divide-x divide-apple-hairline" style={{ x }}>
              {stripDays.map((col) => {
                const cellDrops = dropsByDate[col.dateKey] || [];

                return (
                  <div
                    key={col.dateKey}
                    style={{ flex: "0 0 calc(100% / 21)" }}
                    className="min-w-0 min-h-[420px] flex flex-col"
                  >
                    {/* Column header */}
                    <div
                      className={`p-3 text-center border-b border-apple-hairline ${
                        col.isToday ? "bg-apple-blue/5" : "bg-apple-parchment/60"
                      }`}
                    >
                      <p className="text-[11px] font-semibold text-apple-ink-muted uppercase">
                        {col.dayName}
                        {col.monthLabel ? ` · ${col.monthLabel}` : ""}
                      </p>
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold mt-1 tabular-nums ${
                          col.isToday ? "bg-apple-blue text-white" : "text-apple-ink"
                        }`}
                      >
                        {col.dayNum}
                      </span>
                    </div>

                    {/* Day Drops list */}
                    <div className="p-2.5 space-y-2 flex-1 overflow-y-auto">
                      {cellDrops.length > 0 ? (
                        cellDrops.map((drop) => (
                          <DropCard key={drop.id} drop={drop} onClick={onSelectDrop} />
                        ))
                      ) : (
                        <div className="h-full flex items-center justify-center text-[11px] text-apple-ink-muted/40 font-mono">
                          No drops
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </motion.div>
          </div>
        </div>
      </>
    );
  };

  /* -------------------------------------------------------------------------- */
  /* Day View Rendering (3-day sliding carousel)                                */
  /* -------------------------------------------------------------------------- */
  const renderDayPanel = (targetDay: Date) => {
    const dateKey = formatLocalDate(targetDay);
    const dayDrops = dropsByDate[dateKey] || [];
    const formattedDate = isMounted
      ? targetDay.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : "...";

    return (
      <div key={dateKey} className="w-1/3 shrink-0 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-apple-hairline pb-4">
          <div>
            <h3 className="text-[16px] font-semibold text-apple-ink">{formattedDate}</h3>
            <p className="text-xs text-apple-ink-muted">
              {dayDrops.length} video distribution{dayDrops.length !== 1 ? "s" : ""} scheduled
            </p>
          </div>
          {dateKey === todayStr && (
            <span className="text-xs font-bold bg-apple-blue text-white px-3 py-1 rounded-full">
              Today
            </span>
          )}
        </div>

        {dayDrops.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {dayDrops.map((drop) => (
              <DropCard key={drop.id} drop={drop} onClick={onSelectDrop} />
            ))}
          </div>
        ) : (
          <div className="text-center py-16 space-y-2">
            <p className="text-sm font-medium text-apple-ink">No scheduled drops for this date</p>
            <p className="text-xs text-apple-ink-muted max-w-sm mx-auto">
              Use the &ldquo;+ Schedule Drop&rdquo; button or the upload form to distribute videos on this day.
            </p>
          </div>
        )}
      </div>
    );
  };

  const renderDayView = () => {
    const base = startOfLocalDay(currentDate);
    const prevDay = new Date(base);
    prevDay.setDate(base.getDate() - 1);
    const nextDay = new Date(base);
    nextDay.setDate(base.getDate() + 1);

    return (
      <div className="border border-apple-hairline rounded-2xl bg-apple-canvas shadow-apple-soft overflow-hidden">
        <div className="relative -left-full w-[300%]">
          <motion.div className="flex w-full" style={{ x }}>
            {renderDayPanel(prevDay)}
            {renderDayPanel(base)}
            {renderDayPanel(nextDay)}
          </motion.div>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={viewportRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClickCapture={(e) => {
        if (didDragRef.current) {
          e.preventDefault();
          e.stopPropagation();
          didDragRef.current = false;
        }
      }}
      className={`touch-pan-y overscroll-x-contain ${
        isDragging ? "cursor-grabbing select-none" : "cursor-grab"
      }`}
    >
      {viewMode === "week"
        ? renderWeekView()
        : viewMode === "day"
        ? renderDayView()
        : renderMonthView()}
    </div>
  );
};
