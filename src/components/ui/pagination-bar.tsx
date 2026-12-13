"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBarProps {
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange?: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
  getPageHref?: (targetPage: number) => string;
  basePath?: string;
  defaultPageSize?: number;
  pageSizeOptions?: number[];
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
  onPageSizeChange,
  getPageHref,
  basePath,
  defaultPageSize = 20,
  pageSizeOptions,
  itemLabel = "items",
  className = "",
}) => {
  const router = useRouter();
  if (totalCount === 0) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const rawOptions =
    pageSizeOptions && pageSizeOptions.length > 0 ? pageSizeOptions : [10, 20, 50, 100];
  const normalizedOptions = Array.from(new Set([...rawOptions, pageSize])).sort(
    (a, b) => a - b
  );

  const buildBaseHref = (targetPage: number, targetPageSize: number): string => {
    if (!basePath) return "";
    const params = new URLSearchParams();
    if (targetPage > 1) params.set("page", String(targetPage));
    if (targetPageSize !== defaultPageSize) params.set("pageSize", String(targetPageSize));
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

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
      ? buildBaseHref(targetPage, pageSize)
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

      <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3">
        {(onPageSizeChange || basePath) && (
          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-500">
            <span>Rows:</span>
            <select
              aria-label={`Rows per page for ${itemLabel}`}
              value={pageSize}
              onChange={(e) => {
                const nextSize = Number(e.target.value);
                if (!Number.isFinite(nextSize) || nextSize <= 0) return;
                if (onPageSizeChange) {
                  onPageSizeChange(nextSize);
                } else if (basePath) {
                  router.push(buildBaseHref(1, nextSize));
                }
              }}
              className="h-8 px-2 rounded-[4px] border border-neutral-200 bg-white text-xs font-medium text-neutral-800 hover:border-neutral-300 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 cursor-pointer tabular-nums"
            >
              {normalizedOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}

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
      </div>
    </nav>
  );
};
