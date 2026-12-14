import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import {
  FeedbackClient,
  type FeedbackInitialPrefill,
} from "@/components/feedback/feedback-client";
import { requireApprovedUser } from "@/lib/security/access-control";
import {
  getMyErrorReportsAction,
  getTaskPrefillForReportAction,
} from "@/app/actions/error-reports";
import type { Platform } from "@/types/database";

export const dynamic = "force-dynamic";

function parsePlatform(val?: string): Platform | null {
  if (val === "youtube" || val === "facebook" || val === "instagram") {
    return val;
  }
  return null;
}

export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{
    type?: string;
    taskId?: string;
    platform?: string;
    channel?: string;
    title?: string;
    code?: string;
    stage?: string;
    route?: string;
    error?: string;
  }>;
}) {
  const auth = await requireApprovedUser();
  if (!auth.ok) {
    if (auth.status === 401) {
      redirect("/login?redirectTo=/feedback");
    }
    redirect("/account-status");
  }

  const params = await searchParams;
  const reportType = params.type === "feature" ? "feature" : "bug";
  const taskId = typeof params.taskId === "string" ? params.taskId.trim() : null;

  const [reports, verifiedTask] = await Promise.all([
    getMyErrorReportsAction(),
    taskId ? getTaskPrefillForReportAction(taskId) : Promise.resolve(null),
  ]);

  const queryPlatform = parsePlatform(params.platform);
  const queryTitle = params.title?.trim() || "";
  const resolvedPlatform = verifiedTask?.platform || queryPlatform || null;
  const resolvedChannel = verifiedTask?.channelName || params.channel?.trim() || "";
  const resolvedVideoTitle = verifiedTask?.videoTitle || queryTitle;
  const resolvedCode = verifiedTask?.errorCode || params.code?.trim() || "";
  const resolvedStage = verifiedTask?.errorStage || params.stage?.trim() || "";
  const resolvedError = verifiedTask?.errorMessage || params.error?.trim() || "";

  const defaultBugTitle = resolvedVideoTitle
    ? `${resolvedPlatform ? `[${resolvedPlatform.toUpperCase()}] ` : ""}Failed: ${resolvedVideoTitle}`
    : "";

  const prefill: FeedbackInitialPrefill = {
    reportType,
    taskId: verifiedTask?.taskId || null,
    platform: resolvedPlatform,
    channelName: resolvedChannel,
    route: params.route?.trim() || "",
    errorCode: resolvedCode,
    errorStage: resolvedStage,
    title: reportType === "bug" ? defaultBugTitle.slice(0, 160) : "",
    errorSummary: reportType === "bug" ? resolvedError : "",
    diagnosticPayload:
      verifiedTask?.errorDetails ||
      (resolvedStage || resolvedError || resolvedVideoTitle
        ? {
            source_route: params.route?.trim() || undefined,
            video_title: resolvedVideoTitle || undefined,
            error_stage: resolvedStage || undefined,
          }
        : null),
  };

  return (
    <WorkspaceShell
      title="Bug Reports & Feature Requests"
      subtitle="Error Diagnostics & Product Feedback"
    >
      <FeedbackClient
        initialReports={reports}
        prefill={prefill}
        verifiedTask={verifiedTask}
      />
    </WorkspaceShell>
  );
}
