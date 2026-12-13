"use client";

import React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBarProps {
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange?: (nextPage: number) => void;
  getPageHref?: (targetPage: number) => string;
  basePath?: string;
  itemLabel?: string;
  className?: string;
}

function buildPageWindow(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);

  return pages;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  pageSize,
  totalCount,
  onPageChange,
  getPageHref,
  basePath,
  itemLabel = "items",
  className = "",
}) => {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  if (totalCount === 0 || totalPages <= 1) {
    return null;
  }

  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalCount, safePage * pageSize);
  const windowItems = buildPageWindow(safePage, totalPages);

  const renderControl = (
    targetPage: number,
    disabled: boolean,
    label: React.ReactNode,
    isActive = false,
    ariaLabel?: string
  ) => {
    const baseCls = `min-w-[32px] h-8 px-2.5 rounded-[4px] border text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors tabular-nums ${
      isActive
        ? "bg-neutral-900 text-white border-neutral-900"
        : disabled
        ? "bg-neutral-50 text-neutral-300 border-neutral-200 cursor-not-allowed pointer-events-none"
        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900 cursor-pointer"
    }`;

    const href = getPageHref
      ? getPageHref(targetPage)
      : basePath
      ? targetPage <= 1
        ? basePath
        : `${basePath}?page=${targetPage}`
      : null;

    if (href && !disabled && !isActive) {
      return (
        <Link href={href} className={baseCls} aria-label={ariaLabel}>
          {label}
        </Link>
      );
    }

    return (
      <button
        type="button"
        disabled={disabled || isActive}
        onClick={() => onPageChange?.(targetPage)}
        aria-label={ariaLabel}
        aria-current={isActive ? "page" : undefined}
        className={baseCls}
      >
        {label}
      </button>
    );
  };

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-neutral-200 bg-neutral-50/70 text-xs text-neutral-500 ${className}`}
    >
      <p className="tabular-nums">
        Showing <strong className="text-neutral-900">{startIdx}</strong>&ndash;
        <strong className="text-neutral-900">{endIdx}</strong> of{" "}
        <strong className="text-neutral-900">{totalCount}</strong> {itemLabel}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-1">
        {renderControl(
          safePage - 1,
          safePage <= 1,
          <>
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Prev</span>
          </>,
          false,
          "Previous page"
        )}

        {windowItems.map((entry, idx) =>
          entry === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              className="px-1.5 text-neutral-400 select-none"
              aria-hidden="true"
            >
              &hellip;
            </span>
          ) : (
            <React.Fragment key={entry}>
              {renderControl(entry, false, entry, entry === safePage, `Page ${entry}`)}
            </React.Fragment>
          )
        )}

        {renderControl(
          safePage + 1,
          safePage >= totalPages,
          <>
            <span className="hidden xs:inline sm:inline">Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </>,
          false,
          "Next page"
        )}
      </div>
    </nav>
  );
};
