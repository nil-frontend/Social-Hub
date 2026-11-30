"use client";

import React from "react";
import { DropCard } from "@/components/calendar/drop-card";
import type { CalendarDrop, CalendarViewMode } from "@/types/calendar";

interface CalendarGridProps {
  currentDate: Date;
  drops: CalendarDrop[];
  viewMode: CalendarViewMode;
  onSelectDrop: (drop: CalendarDrop) => void;
  onSelectDate?: (date: Date) => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const CalendarGrid: React.FC<CalendarGridProps> = ({
  currentDate,
  drops,
  viewMode,
  onSelectDrop,
  onSelectDate,
}) => {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  // Helper to format date to YYYY-MM-DD in local time
  const formatLocalDate = (d: Date) => {
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const todayStr = formatLocalDate(new Date());

  // Group drops by local YYYY-MM-DD
  const dropsByDate: Record<string, CalendarDrop[]> = {};
  for (const drop of drops) {
    const d = new Date(drop.scheduledAt);
    if (isNaN(d.getTime())) continue;
    const key = formatLocalDate(d);
    if (!dropsByDate[key]) dropsByDate[key] = [];
    dropsByDate[key].push(drop);
  }

  /* -------------------------------------------------------------------------- */
  /* Month View Rendering                                                       */
  /* -------------------------------------------------------------------------- */
  const renderMonthView = () => {
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 for Sunday
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    // 42 cells grid (6 weeks x 7 days)
    const totalCells = 42;
    const cells = [];

    // 1. Previous month trailing days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const cellDate = new Date(year, month - 1, dayNum);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum,
        isCurrentMonth: false,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    // 2. Current month days
    for (let day = 1; day <= daysInCurrentMonth; day++) {
      const cellDate = new Date(year, month, day);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum: day,
        isCurrentMonth: true,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    // 3. Next month leading days
    const remaining = totalCells - cells.length;
    for (let day = 1; day <= remaining; day++) {
      const cellDate = new Date(year, month + 1, day);
      const dateKey = formatLocalDate(cellDate);
      cells.push({
        date: cellDate,
        dayNum: day,
        isCurrentMonth: false,
        dateKey,
        isToday: dateKey === todayStr,
      });
    }

    return (
      <div className="border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft">
        {/* Weekday headers */}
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

        {/* Calendar days grid */}
        <div className="grid grid-cols-7 auto-rows-[minmax(120px,auto)] divide-x divide-y divide-apple-hairline">
          {cells.map((cell, idx) => {
            const cellDrops = dropsByDate[cell.dateKey] || [];

            return (
              <div
                key={idx}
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

  /* -------------------------------------------------------------------------- */
  /* Week View Rendering                                                        */
  /* -------------------------------------------------------------------------- */
  const renderWeekView = () => {
    const current = new Date(currentDate);
    const dayOfWeek = current.getDay();
    const sunday = new Date(current);
    sunday.setDate(current.getDate() - dayOfWeek);

    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      const dateKey = formatLocalDate(d);
      weekDays.push({
        date: d,
        dateKey,
        dayName: WEEKDAYS[i],
        dayNum: d.getDate(),
        isToday: dateKey === todayStr,
      });
    }

    return (
      <div className="border border-apple-hairline rounded-2xl overflow-hidden bg-apple-canvas shadow-apple-soft">
        <div className="grid grid-cols-7 divide-x divide-apple-hairline">
          {weekDays.map((col, idx) => {
            const cellDrops = dropsByDate[col.dateKey] || [];

            return (
              <div key={idx} className="min-h-[420px] flex flex-col">
                {/* Column header */}
                <div
                  className={`p-3 text-center border-b border-apple-hairline ${
                    col.isToday ? "bg-apple-blue/5" : "bg-apple-parchment/60"
                  }`}
                >
                  <p className="text-[11px] font-semibold text-apple-ink-muted uppercase">
                    {col.dayName}
                  </p>
                  <span
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold mt-1 ${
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
        </div>
      </div>
    );
  };

  /* -------------------------------------------------------------------------- */
  /* Day View Rendering                                                         */
  /* -------------------------------------------------------------------------- */
  const renderDayView = () => {
    const dateKey = formatLocalDate(currentDate);
    const dayDrops = dropsByDate[dateKey] || [];
    const formattedDate = currentDate.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    return (
      <div className="border border-apple-hairline rounded-2xl bg-apple-canvas p-6 shadow-apple-soft space-y-4">
        <div className="flex items-center justify-between border-b border-apple-hairline pb-4">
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
              Use the "+ Schedule Drop" button or the upload form to distribute videos on this day.
            </p>
          </div>
        )}
      </div>
    );
  };

  if (viewMode === "week") return renderWeekView();
  if (viewMode === "day") return renderDayView();
  return renderMonthView();
};
