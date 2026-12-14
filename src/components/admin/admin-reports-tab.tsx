"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import toast from "react-hot-toast";
import {
  Bug,
  Lightbulb,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles,
  FileJson,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  X,
} from "lucide-react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { LocalTime } from "@/components/ui/local-time";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { PlatformIcon } from "@/components/ui/platform-icon";
import {
  updateErrorReportStatusAction,
  type AdminErrorReportRow,
  type AdminFailedTaskRow,
} from "@/app/actions/admin";
import type { ErrorReportStatus } from "@/types/database";

type ReportsSubTab = "all" | "bug" | "feature" | "task_failures";

interface AdminReportsTabProps {
  errorReports: AdminErrorReportRow[];
  failedTasks: AdminFailedTaskRow[];
  search: string;
  pageSize: number;
  onPageSizeChange: (nextSize: number) => void;
  onRefresh: () => void;
}

function getStatusBadge(status: ErrorReportStatus): {
  label: string;
  variant: "neutral" | "warning" | "success" | "facebook";
  icon: React.ReactNode;
} {
  switch (status) {
    case "investigating":
      return {
        label: "Investigating",
        variant: "warning",
        icon: <Clock className="w-3 h-3" />,
      };
    case "planned":
      return {
        label: "Planned",
        variant: "facebook",
        icon: <Sparkles className="w-3 h-3" />,
      };
    case "resolved":
      return {
        label: "Resolved",
        variant: "success",
        icon: <CheckCircle2 className="w-3 h-3" />,
      };
    default:
      return {
        label: "Open",
        variant: "neutral",
        icon: <AlertCircle className="w-3 h-3" />,
      };
  }
}

export const AdminReportsTab: React.FC<AdminReportsTabProps> = ({
  errorReports,
  failedTasks,
  search,
  pageSize,
  onPageSizeChange,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<ReportsSubTab>("all");
  const [page, setPage] = useState(1);
  const [expandedDiagIds, setExpandedDiagIds] = useState<Record<string, boolean>>({});
  const [triageTarget, setTriageTarget] = useState<AdminErrorReportRow | null>(null);
  const [triageStatus, setTriageStatus] = useState<ErrorReportStatus>("investigating");
  const [triageNote, setTriageNote] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setPage(1);
  }, [search]);

  const toggleDiag = (id: string) => {
    setExpandedDiagIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openTriageModal = (report: AdminErrorReportRow) => {
    setTriageTarget(report);
    setTriageStatus(report.status);
    setTriageNote(report.admin_note || "");
  };

  const handleSaveTriage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!triageTarget) return;
    startTransition(async () => {
      const res = await updateErrorReportStatusAction({
        reportId: triageTarget.id,
        status: triageStatus,
        adminNote: triageNote.trim() || null,
      });
      if (!res.success) {
        toast.error(res.error || "Could not update report status.");
        return;
      }
      toast.success(`Report marked ${triageStatus}`);
      setTriageTarget(null);
      onRefresh();
    });
  };

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return errorReports.filter((r) => {
      if (subTab === "bug" && r.report_type !== "bug") return false;
      if (subTab === "feature" && r.report_type !== "feature") return false;
      if (!q) return true;
      const hay = [
        r.title,
        r.error_code,
        r.error_summary,
        r.user_note,
        r.user_email,
        r.channel_name,
        r.platform,
        r.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [errorReports, subTab, search]);

  const filteredFailedTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return failedTasks.filter((t) => {
      if (!q) return true;
      const hay = [
        t.video_title,
        t.error_code,
        t.error_stage,
        t.error_message,
        t.user_email,
        t.channel_name,
        t.platform,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [failedTasks, search]);

  const bugCount = errorReports.filter((r) => r.report_type === "bug").length;
  const featureCount = errorReports.filter((r) => r.report_type === "feature").length;

  const activeTotal =
    subTab === "task_failures" ? filteredFailedTasks.length : filteredReports.length;
  const safePage = Math.min(page, Math.max(1, Math.ceil(activeTotal / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = safePage * pageSize;

  const paginatedReports = filteredReports.slice(sliceStart, sliceEnd);
  const paginatedTasks = filteredFailedTasks.slice(sliceStart, sliceEnd);

  return (
    <AppleCard variant="canvas" className="overflow-hidden">
      {/* Filter Header */}
      <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: `All Reports (${errorReports.length})` },
            { id: "bug", label: `Bug Reports (${bugCount})` },
            { id: "feature", label: `Feature Requests (${featureCount})` },
            { id: "task_failures", label: `Auto-Captured Task Failures (${failedTasks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setSubTab(tab.id);
              setPage(1);
            }}
            className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium transition-colors cursor-pointer ${
              subTab === tab.id
                ? "bg-neutral-900 text-white"
                : "bg-white border border-neutral-200 text-neutral-600 hover:text-neutral-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* View 1: User Bug Reports & Feature Requests */}
      {subTab !== "task_failures" ? (
        filteredReports.length === 0 ? (
          <div className="p-10 text-center text-xs text-neutral-500">
            No matching bug reports or feature requests found.
          </div>
        ) : (
          <>
            <div className="divide-y divide-neutral-200">
              {paginatedReports.map((rep) => {
                const statusUi = getStatusBadge(rep.status);
                const diagKeys = Object.keys(rep.diagnostic_payload || {});
                const isDiagOpen = Boolean(expandedDiagIds[rep.id]);

                return (
                  <div key={rep.id} className="p-4 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AppleBadge
                            variant={rep.report_type === "bug" ? "error" : "warning"}
                            size="sm"
                          >
                            {rep.report_type === "bug" ? (
                              <Bug className="w-3 h-3" />
                            ) : (
                              <Lightbulb className="w-3 h-3" />
                            )}
                            <span>{rep.report_type === "bug" ? "Bug" : "Feature"}</span>
                          </AppleBadge>

                          <AppleBadge variant={statusUi.variant} size="sm">
                            {statusUi.icon}
                            <span>{statusUi.label}</span>
                          </AppleBadge>

                          {rep.platform && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-700 bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded-[4px]">
                              <PlatformIcon
                                platform={rep.platform}
                                variant="brand"
                                className="w-3 h-3"
                              />
                              <span className="capitalize">{rep.platform}</span>
                            </span>
                          )}

                          {rep.error_code && (
                            <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-rose-50 border border-rose-200 text-rose-700">
                              {rep.error_code}
                            </span>
                          )}

                          <span className="text-xs font-medium text-neutral-700">
                            {rep.user_email}
                          </span>

                          {rep.channel_name && (
                            <span className="text-[11px] text-neutral-500">
                              • {rep.channel_name}
                            </span>
                          )}
                        </div>

                        <h4 className="text-[13.5px] font-semibold text-neutral-900">
                          {rep.title}
                        </h4>

                        {rep.error_summary && (
                          <p className="text-[11.5px] font-mono text-rose-800 bg-rose-50/80 border border-rose-200 rounded-[4px] px-2.5 py-1.5 break-words whitespace-pre-wrap">
                            {rep.error_summary}
                          </p>
                        )}

                        <p className="text-xs text-neutral-700 whitespace-pre-wrap break-words">
                          {rep.user_note}
                        </p>

                        {rep.admin_note && (
                          <div className="p-2 rounded-[4px] bg-emerald-50/75 border border-emerald-200 text-[11.5px] text-emerald-900">
                            <span className="font-semibold">Admin Note:</span> {rep.admin_note}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-[11px] text-neutral-400 tabular-nums">
                          <LocalTime date={rep.created_at} />
                        </span>
                        <AppleButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openTriageModal(rep)}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Triage / Reply</span>
                        </AppleButton>
                      </div>
                    </div>

                    {diagKeys.length > 0 && (
                      <div className="rounded-[4px] border border-neutral-200 bg-neutral-50">
                        <button
                          type="button"
                          onClick={() => toggleDiag(rep.id)}
                          className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <FileJson className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Inspect Diagnostic Payload ({diagKeys.length} keys)</span>
                          </span>
                          {isDiagOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isDiagOpen && (
                          <pre className="p-3 border-t border-neutral-200 text-[11px] font-mono text-neutral-600 overflow-x-auto max-h-60">
                            {JSON.stringify(rep.diagnostic_payload, null, 2)}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <PaginationBar
              page={safePage}
              pageSize={pageSize}
              totalCount={filteredReports.length}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPage(1);
                onPageSizeChange(next);
              }}
              pageSizeOptions={[10, 20, 50, 100]}
              itemLabel="reports"
            />
          </>
        )
      ) : filteredFailedTasks.length === 0 ? (
        <div className="p-10 text-center text-xs text-neutral-500">
          No failed publish tasks recorded.
        </div>
      ) : (
        /* View 2: Auto-Captured Publish Task Failures */
        <>
          <div className="divide-y divide-neutral-200">
            {paginatedTasks.map((task) => {
              const diagKeys = Object.keys(task.error_details || {});
              const isDiagOpen = Boolean(expandedDiagIds[`task-${task.id}`]);

              return (
                <div key={task.id} className="p-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-700 bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded-[4px]">
                        <PlatformIcon
                          platform={task.platform}
                          variant="brand"
                          className="w-3 h-3"
                        />
                        <span className="capitalize">{task.platform}</span>
                      </span>
                      {task.error_code && (
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-rose-50 border border-rose-200 text-rose-700">
                          {task.error_code}
                        </span>
                      )}
                      {task.error_stage && (
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-neutral-100 border border-neutral-200 text-neutral-600">
                          {task.error_stage}
                        </span>
                      )}
                      {task.retry_count > 0 && (
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-amber-50 border border-amber-200 text-amber-800">
                          Attempts: {task.retry_count}
                        </span>
                      )}
                      <span className="text-xs font-medium text-neutral-800">
                        {task.user_email}
                      </span>
                      <span className="text-[11px] text-neutral-500">
                        • {task.channel_name}
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                      <LocalTime date={task.created_at} />
                    </span>
                  </div>

                  <p className="text-[13px] font-semibold text-neutral-900">
                    {task.video_title}
                  </p>

                  {task.error_message && (
                    <p className="text-[11.5px] font-mono text-rose-800 bg-rose-50/80 border border-rose-200 rounded-[4px] px-2.5 py-1.5 break-words whitespace-pre-wrap">
                      {task.error_message}
                    </p>
                  )}

                  {diagKeys.length > 0 && (
                    <div className="rounded-[4px] border border-neutral-200 bg-neutral-50">
                      <button
                        type="button"
                        onClick={() => toggleDiag(`task-${task.id}`)}
                        className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <FileJson className="w-3.5 h-3.5 text-neutral-500" />
                          <span>Worker Telemetry JSON ({diagKeys.length} keys)</span>
                        </span>
                        {isDiagOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {isDiagOpen && (
                        <pre className="p-3 border-t border-neutral-200 text-[11px] font-mono text-neutral-600 overflow-x-auto max-h-60">
                          {JSON.stringify(task.error_details, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            totalCount={filteredFailedTasks.length}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPage(1);
              onPageSizeChange(next);
            }}
            pageSizeOptions={[10, 20, 50, 100]}
            itemLabel="task failures"
          />
        </>
      )}

      {/* Triage / Admin Reply Modal */}
      {triageTarget && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
          onClick={() => setTriageTarget(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[14px] font-semibold text-neutral-900">
                  Triage Feedback Report
                </h3>
                <p className="text-[11px] text-neutral-500 truncate">
                  {triageTarget.user_email} • {triageTarget.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTriageTarget(null)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTriage} className="p-4 sm:p-5 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Triage Status
                </label>
                <select
                  value={triageStatus}
                  onChange={(e) => setTriageStatus(e.target.value as ErrorReportStatus)}
                  className="w-full h-9 px-3 rounded-[4px] border border-neutral-200 bg-white text-[13px] text-neutral-900 focus:outline-none focus:border-neutral-900"
                >
                  <option value="open">Open</option>
                  <option value="investigating">Investigating</option>
                  <option value="planned">Planned</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Admin Reply / Resolution Note (Visible to User)
                </label>
                <textarea
                  value={triageNote}
                  onChange={(e) => setTriageNote(e.target.value)}
                  rows={4}
                  maxLength={1500}
                  placeholder="Share status update, workaround, or release confirmation..."
                  className="w-full p-2.5 rounded-[4px] border border-neutral-200 bg-white text-[12.5px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setTriageTarget(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton type="submit" size="sm" isLoading={isPending}>
                  Save Triage Update
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppleCard>
  );
};
