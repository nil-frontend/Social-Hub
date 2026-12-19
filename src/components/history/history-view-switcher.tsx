import Link from "next/link";
import { List, Layers } from "lucide-react";

interface HistoryViewSwitcherProps {
  active: "all" | "batches";
  batchCount?: number;
}

export function HistoryViewSwitcher({
  active,
  batchCount,
}: HistoryViewSwitcherProps) {
  return (
    <div className="inline-flex items-center bg-neutral-100 p-1 rounded-[6px] border border-neutral-200 shrink-0">
      <Link
        href="/history"
        className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 whitespace-nowrap ${
          active === "all"
            ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
            : "text-neutral-500 hover:text-neutral-900"
        }`}
      >
        <List className="w-3.5 h-3.5" />
        <span>All Activity</span>
      </Link>

      <Link
        href="/history/batches"
        className={`px-3.5 py-1.5 text-xs font-medium rounded-[4px] transition-colors flex items-center gap-1.5 whitespace-nowrap ${
          active === "batches"
            ? "bg-white text-neutral-900 shadow-apple-soft font-semibold"
            : "text-neutral-500 hover:text-neutral-900"
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        <span>Bulk Scheduled</span>
        {typeof batchCount === "number" && batchCount > 0 && (
          <span className="px-1.5 py-0.2 text-[10px] font-mono rounded-[3px] bg-neutral-200/80 text-neutral-700 tabular-nums">
            {batchCount}
          </span>
        )}
      </Link>
    </div>
  );
}
