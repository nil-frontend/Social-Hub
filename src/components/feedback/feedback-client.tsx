"use client";

import React, { useMemo, useState, useTransition } from "react";
import toast from "react-hot-toast";
import {
  Bug,
  Lightbulb,
  Send,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles,
  FileJson,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from "lucide-react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AppleInput } from "@/components/ui/apple/input";
import { LocalTime } from "@/components/ui/local-time";
import { PlatformIcon } from "@/components/ui/platform-icon";
import {
  submitErrorReportAction,
  type TaskReportPrefill,
} from "@/app/actions/error-reports";
import type {
  ErrorReport,
  ErrorReportStatus,
  ErrorReportType,
  Platform,
} from "@/types/database";

export interface FeedbackInitialPrefill {
  reportType: ErrorReportType;
  taskId: string | null;
  platform: Platform | null;
  channelName: string;
  route: string;
  errorCode: string;
  errorStage: string;
  title: string;
  errorSummary: string;
  diagnosticPayload: Record<string, unknown> | null;
}

interface FeedbackClientProps {
  initialReports: ErrorReport[];
  prefill: FeedbackInitialPrefill;
  verifiedTask: TaskReportPrefill | null;
}

const FEATURE_AREAS = [
  "Distribute & Batch Upload",
  "Content Calendar & Scheduling",
  "Analytics & Insights",
  "Connected Channels & OAuth",
  "AI Copilot & Prompts",
  "Publishing History",
  "General Workspace",
] as const;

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

export const FeedbackClient: React.FC<FeedbackClientProps> = ({
  initialReports,
  prefill,
  verifiedTask,
}) => {
  const [reports, setReports] = useState<ErrorReport[]>(initialReports);
  const [listFilter, setListFilter] = useState<"all" | ErrorReportType>("all");
  const [isPending, startTransition] = useTransition();

  const [reportType, setReportType] = useState<ErrorReportType>(prefill.reportType);
  const [taskId, setTaskId] = useState<string | null>(prefill.taskId);
  const [platform, setPlatform] = useState<Platform | "">(prefill.platform || "");
  const [channelName, setChannelName] = useState(prefill.channelName);
  const [route, setRoute] = useState(
    prefill.route || (prefill.reportType === "feature" ? FEATURE_AREAS[0] : "/feedback")
  );
  const [errorCode, setErrorCode] = useState(prefill.errorCode);
  const [title, setTitle] = useState(prefill.title);
  const [errorSummary, setErrorSummary] = useState(prefill.errorSummary);
  const [userNote, setUserNote] = useState("");
  const [showDiagPreview, setShowDiagPreview] = useState(false);

  const hasPrefillContext = Boolean(
    taskId || prefill.errorSummary || prefill.errorCode || prefill.title
  );

  const diagnosticPayload = useMemo(() => {
    const base: Record<string, unknown> = {
      ...(prefill.diagnosticPayload || {}),
    };
    if (verifiedTask?.errorDetails) {
      Object.assign(base, verifiedTask.errorDetails);
    }
    if (prefill.errorStage) {
      base.error_stage = prefill.errorStage;
    }
    if (verifiedTask) {
      base.retry_count = verifiedTask.retryCount;
      base.video_title = verifiedTask.videoTitle;
    }
    return Object.keys(base).length > 0 ? base : null;
  }, [prefill.diagnosticPayload, prefill.errorStage, verifiedTask]);

  const handleClearPrefill = () => {
    setTaskId(null);
    setPlatform("");
    setChannelName("");
    setErrorCode("");
    setTitle("");
    setErrorSummary("");
    setRoute(reportType === "feature" ? FEATURE_AREAS[0] : "/feedback");
    toast.success("Cleared pre-filled error details.");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (title.trim().length < 3) {
      toast.error("Please enter a concise summary title (at least 3 characters).");
      return;
    }
    if (userNote.trim().length < 5) {
      toast.error(
        reportType === "bug"
          ? "Please add a short note on what happened or what you expected."
          : "Please describe the feature idea and how it helps your workflow."
      );
      return;
    }

    startTransition(async () => {
      const res = await submitErrorReportAction({
        reportType,
        taskId: reportType === "bug" ? taskId : null,
        platform: platform || null,
        channelName: channelName.trim() || null,
        route: route.trim() || "/feedback",
        errorCode: reportType === "bug" ? errorCode.trim() || null : null,
        title: title.trim(),
        errorSummary: reportType === "bug" ? errorSummary.trim() || null : null,
        userNote: userNote.trim(),
        diagnosticPayload: reportType === "bug" ? diagnosticPayload || {} : {},
      });

      if (!res.success || !res.report) {
        toast.error(res.error || "Could not submit your feedback.");
        return;
      }

      setReports((prev) => [res.report!, ...prev]);
      toast.success(
        reportType === "bug"
          ? "Bug report submitted! Our team can now inspect the full diagnostics."
          : "Feature request submitted! Track status on the right."
      );

      // Reset inputs cleanly after submit
      setTaskId(null);
      setTitle("");
      setErrorCode("");
      setErrorSummary("");
      setUserNote("");
      setChannelName("");
      setPlatform("");
    });
  };

  const filteredReports = useMemo(() => {
    if (listFilter === "all") return reports;
    return reports.filter((r) => r.report_type === listFilter);
  }, [reports, listFilter]);

  return (
    <div className="space-y-6">
      {/* Type Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex bg-neutral-100 p-1 rounded-[6px] border border-neutral-200 self-start">
          <button
            type="button"
            onClick={() => setReportType("bug")}
            className={`px-3.5 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              reportType === "bug"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Bug className="w-3.5 h-3.5 text-rose-600" />
            <span>Report a Bug / Upload Error</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReportType("feature");
              if (!FEATURE_AREAS.includes(route as (typeof FEATURE_AREAS)[number])) {
                setRoute(FEATURE_AREAS[0]);
              }
            }}
            className={`px-3.5 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              reportType === "feature"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
            <span>Request a Feature</span>
          </button>
        </div>

        <p className="text-xs text-neutral-500">
          Direct channel to product engineering — review &amp; edit any details before sending.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Submission Form */}
        <AppleCard variant="canvas" className="lg:col-span-7 p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15.5px] font-semibold text-neutral-900 flex items-center gap-2">
                {reportType === "bug" ? (
                  <>
                    <Bug className="w-4 h-4 text-rose-600" />
                    <span>Submit Bug / Upload Error Report</span>
                  </>
                ) : (
                  <>
                    <Lightbulb className="w-4 h-4 text-amber-600" />
                    <span>Submit Feature Request</span>
                  </>
                )}
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                {reportType === "bug"
                  ? "Pre-filled error diagnostics can be edited or annotated with context before submission."
                  : "Suggest new workflows, platform integrations, or quality-of-life improvements."}
              </p>
            </div>
          </div>

          {reportType === "bug" && hasPrefillContext && (
            <div className="p-3 rounded-[6px] bg-amber-50/90 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Pre-filled from your failed drop{" "}
                  {verifiedTask ? `(${verifiedTask.videoTitle})` : ""}. Every field below is
                  editable.
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearPrefill}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] bg-white border border-amber-200 text-[11px] font-medium text-amber-800 hover:bg-amber-100 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear Prefill</span>
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                {reportType === "bug" ? "Issue Title" : "Feature Title"} *
              </label>
              <AppleInput
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  reportType === "bug"
                    ? "e.g., [IG] Scheduled Reel failed on Meta Graph API container creation"
                    : "e.g., Add TikTok / LinkedIn scheduling or custom batch caption templates"
                }
                maxLength={160}
                required
              />
            </div>

            {reportType === "bug" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                      Platform
                    </label>
                    <select
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value as Platform | "")}
                      className="w-full h-9 px-3 rounded-[4px] border border-neutral-200 bg-white text-[13px] text-neutral-900 focus:outline-none focus:border-neutral-900"
                    >
                      <option value="">General / App-wide</option>
                      <option value="instagram">Instagram</option>
                      <option value="youtube">YouTube</option>
                      <option value="facebook">Facebook</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                      Channel / Account
                    </label>
                    <AppleInput
                      value={channelName}
                      onChange={(e) => setChannelName(e.target.value)}
                      placeholder="e.g., @nil.lessons"
                      maxLength={160}
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                      Error Code
                    </label>
                    <AppleInput
                      value={errorCode}
                      onChange={(e) => setErrorCode(e.target.value)}
                      placeholder="e.g., META_TRANSIENT_2"
                      maxLength={80}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                    Error Details / Log Message (Editable)
                  </label>
                  <textarea
                    value={errorSummary}
                    onChange={(e) => setErrorSummary(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Paste or edit the exact error message shown during upload or scheduling..."
                    className="w-full p-3 rounded-[4px] border border-neutral-200 bg-white text-[12.5px] font-mono text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
                  />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                    Product Area
                  </label>
                  <select
                    value={route}
                    onChange={(e) => setRoute(e.target.value)}
                    className="w-full h-9 px-3 rounded-[4px] border border-neutral-200 bg-white text-[13px] text-neutral-900 focus:outline-none focus:border-neutral-900"
                  >
                    {FEATURE_AREAS.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                    Platform Focus (Optional)
                  </label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as Platform | "")}
                    className="w-full h-9 px-3 rounded-[4px] border border-neutral-200 bg-white text-[13px] text-neutral-900 focus:outline-none focus:border-neutral-900"
                  >
                    <option value="">All Platforms</option>
                    <option value="instagram">Instagram</option>
                    <option value="youtube">YouTube</option>
                    <option value="facebook">Facebook</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="block text-[12px] font-medium text-neutral-700 mb-1.5">
                {reportType === "bug"
                  ? "What happened & extra context *"
                  : "Describe your feature idea & why it matters *"}
              </label>
              <textarea
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                rows={4}
                required
                minLength={5}
                maxLength={4000}
                placeholder={
                  reportType === "bug"
                    ? "Tell us what you clicked, file size / hosted URL used, or any steps to reproduce..."
                    : "Explain the workflow you want to automate or improve..."
                }
                className="w-full p-3 rounded-[4px] border border-neutral-200 bg-white text-[13px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
              />
            </div>

            {reportType === "bug" && diagnosticPayload && (
              <div className="rounded-[6px] border border-neutral-200 bg-neutral-50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDiagPreview((prev) => !prev)}
                  className="w-full px-3 py-2 flex items-center justify-between text-[11.5px] font-medium text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <FileJson className="w-3.5 h-3.5 text-neutral-500" />
                    <span>
                      Attached Sanitized Task Diagnostics (
                      {Object.keys(diagnosticPayload).length} fields)
                    </span>
                  </span>
                  {showDiagPreview ? (
                    <ChevronUp className="w-3.5 h-3.5 text-neutral-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-neutral-500" />
                  )}
                </button>
                {showDiagPreview && (
                  <pre className="p-3 border-t border-neutral-200 text-[11px] font-mono text-neutral-600 overflow-x-auto max-h-48">
                    {JSON.stringify(diagnosticPayload, null, 2)}
                  </pre>
                )}
              </div>
            )}

            <div className="pt-1 flex items-center justify-end">
              <AppleButton
                type="submit"
                isLoading={isPending}
                loadingText="Submitting..."
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {reportType === "bug" ? "Submit Bug Report" : "Submit Feature Request"}
                </span>
              </AppleButton>
            </div>
          </form>
        </AppleCard>

        {/* Right: User's Submitted Reports & Roadmap Tracker */}
        <AppleCard variant="canvas" className="lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-neutral-900">
                Your Submissions ({reports.length})
              </h3>
              <p className="text-[11px] text-neutral-500">
                Track triage progress and admin replies.
              </p>
            </div>

            <div className="inline-flex bg-white border border-neutral-200 rounded-[4px] p-0.5 text-[11px]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "bug", label: "Bugs" },
                  { id: "feature", label: "Ideas" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setListFilter(tab.id)}
                  className={`px-2 py-0.5 rounded-[3px] font-medium cursor-pointer ${
                    listFilter === tab.id
                      ? "bg-neutral-900 text-white"
                      : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500">
              No bug reports or feature requests submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 max-h-[680px] overflow-y-auto">
              {filteredReports.map((item) => {
                const statusUi = getStatusBadge(item.status);
                return (
                  <div key={item.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <AppleBadge
                          variant={item.report_type === "bug" ? "error" : "warning"}
                          size="sm"
                        >
                          {item.report_type === "bug" ? (
                            <Bug className="w-3 h-3" />
                          ) : (
                            <Lightbulb className="w-3 h-3" />
                          )}
                          <span>{item.report_type === "bug" ? "Bug" : "Feature"}</span>
                        </AppleBadge>
                        {item.platform && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded-[4px]">
                            <PlatformIcon
                              platform={item.platform}
                              variant="brand"
                              className="w-3 h-3"
                            />
                            <span className="capitalize">{item.platform}</span>
                          </span>
                        )}
                        {item.error_code && (
                          <span className="text-[10.5px] font-mono text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-[4px]">
                            {item.error_code}
                          </span>
                        )}
                      </div>

                      <AppleBadge variant={statusUi.variant} size="sm" className="shrink-0">
                        {statusUi.icon}
                        <span>{statusUi.label}</span>
                      </AppleBadge>
                    </div>

                    <p className="text-[13px] font-semibold text-neutral-900 leading-snug">
                      {item.title}
                    </p>

                    {item.error_summary && (
                      <p className="text-[11px] font-mono text-rose-700 bg-rose-50/70 border border-rose-200/80 rounded-[4px] px-2.5 py-1.5 line-clamp-3 break-words">
                        {item.error_summary}
                      </p>
                    )}

                    <p className="text-[12px] text-neutral-600 whitespace-pre-wrap break-words">
                      {item.user_note}
                    </p>

                    {item.admin_note && (
                      <div className="p-2.5 rounded-[4px] bg-emerald-50/80 border border-emerald-200 text-[11.5px] text-emerald-900 space-y-0.5">
                        <p className="font-semibold text-emerald-800">Admin Reply</p>
                        <p className="whitespace-pre-wrap break-words">{item.admin_note}</p>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-neutral-400 tabular-nums pt-0.5">
                      <span>{item.channel_name || item.route || "Workspace"}</span>
                      <LocalTime date={item.created_at} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AppleCard>
      </div>
    </div>
  );
};
