"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireApprovedUser } from "@/lib/security/access-control";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { sanitizeErrorDetails, inferPlatformErrorCode } from "@/lib/utils/error-sanitizer";
import {
  errorReportSubmitSchema,
  parseBody,
  uuidSchema,
} from "@/lib/validation/schemas";
import type { ErrorReport, Platform } from "@/types/database";

const ERROR_REPORT_COLUMNS =
  "id, user_id, report_type, task_id, platform, channel_name, route, error_code, title, error_summary, user_note, diagnostic_payload, status, admin_note, resolved_at, created_at, updated_at";

export interface TaskReportPrefill {
  taskId: string;
  platform: Platform;
  channelName: string;
  videoTitle: string;
  errorCode: string | null;
  errorStage: string | null;
  errorMessage: string | null;
  errorDetails: Record<string, unknown> | null;
  retryCount: number;
}

function redactInlineTokens(text: string | null | undefined, maxLen: number): string | null {
  if (!text) return null;
  const cleaned = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/(access_token|refresh_token|client_secret|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .trim();
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

/**
 * Loads authenticated user's own Bug Reports & Feature Requests.
 */
export async function getMyErrorReportsAction(): Promise<ErrorReport[]> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) return [];

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("error_reports")
      .select(ERROR_REPORT_COLUMNS)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[Feedback] Failed to fetch user error reports:", error);
      return [];
    }

    return (data as ErrorReport[]) || [];
  } catch (err) {
    console.error("[Feedback] Exception fetching error reports:", err);
    return [];
  }
}

/**
 * Loads verified task diagnostics for pre-filling `/feedback?type=bug&taskId=...`.
 */
export async function getTaskPrefillForReportAction(
  taskId: string
): Promise<TaskReportPrefill | null> {
  try {
    const parsedId = uuidSchema.safeParse(taskId);
    if (!parsedId.success) return null;

    const auth = await requireApprovedUser();
    if (!auth.ok) return null;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("publish_tasks")
      .select(`
        id,
        error_message,
        error_code,
        error_stage,
        error_details,
        retry_count,
        social_accounts (
          account_name,
          platform
        ),
        video_drafts (
          title
        )
      `)
      .eq("id", parsedId.data)
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const accountRel = Array.isArray(data.social_accounts)
      ? data.social_accounts[0]
      : data.social_accounts;
    const draftRel = Array.isArray(data.video_drafts)
      ? data.video_drafts[0]
      : data.video_drafts;

    const platform = ((accountRel as { platform?: string } | null)?.platform || "youtube") as Platform;
    const channelName =
      (accountRel as { account_name?: string } | null)?.account_name || "Connected Channel";
    const videoTitle =
      (draftRel as { title?: string } | null)?.title || "Untitled Video";
    const errorMessage = redactInlineTokens(data.error_message, 2000);
    const errorCode =
      data.error_code || (errorMessage ? inferPlatformErrorCode(platform, errorMessage) : null);

    return {
      taskId: data.id,
      platform,
      channelName,
      videoTitle,
      errorCode,
      errorStage: data.error_stage ?? null,
      errorMessage,
      errorDetails: sanitizeErrorDetails(
        data.error_details as Record<string, unknown> | null | undefined
      ),
      retryCount: data.retry_count ?? 0,
    };
  } catch (err) {
    console.error("[Feedback] Failed to load task prefill:", err);
    return null;
  }
}

/**
 * Submits a validated Bug Report or Feature Request for the approved user.
 */
export async function submitErrorReportAction(input: {
  reportType: "bug" | "feature";
  taskId?: string | null;
  platform?: Platform | null;
  channelName?: string | null;
  route?: string | null;
  errorCode?: string | null;
  title: string;
  errorSummary?: string | null;
  userNote: string;
  diagnosticPayload?: Record<string, unknown> | null;
}): Promise<{
  success: boolean;
  report?: ErrorReport;
  error?: string;
}> {
  try {
    const auth = await requireApprovedUser();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }
    const { user } = auth;

    const rl = await checkRateLimit(
      RATE_LIMITS.ERROR_REPORT_SUBMIT,
      `user:${user.id}:error_report`
    );
    if (!rl.allowed) {
      return {
        success: false,
        error: `Please wait ${rl.retryAfterSeconds}s before submitting another report.`,
      };
    }

    const parsed = parseBody(errorReportSubmitSchema, input);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }
    const clean = parsed.data;

    const supabase = await createClient();

    let verifiedTaskDetails: Record<string, unknown> | null = null;
    let verifiedPlatform: Platform | null = clean.platform ?? null;
    let verifiedChannelName: string | null = clean.channelName?.trim() || null;
    let verifiedErrorCode: string | null = clean.errorCode?.trim() || null;

    if (clean.taskId) {
      const { data: taskRow, error: taskErr } = await supabase
        .from("publish_tasks")
        .select(`
          id,
          status,
          error_message,
          error_code,
          error_stage,
          error_details,
          retry_count,
          scheduled_publish_at,
          social_accounts (
            account_name,
            platform
          )
        `)
        .eq("id", clean.taskId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (taskErr || !taskRow) {
        return {
          success: false,
          error: "Referenced publishing task was not found or belongs to another account.",
        };
      }

      const acc = Array.isArray(taskRow.social_accounts)
        ? taskRow.social_accounts[0]
        : taskRow.social_accounts;

      if (!verifiedPlatform && acc && (acc as { platform?: string }).platform) {
        verifiedPlatform = (acc as { platform: Platform }).platform;
      }
      if (!verifiedChannelName && acc && (acc as { account_name?: string }).account_name) {
        verifiedChannelName = (acc as { account_name: string }).account_name;
      }
      if (!verifiedErrorCode && taskRow.error_code) {
        verifiedErrorCode = taskRow.error_code;
      }

      verifiedTaskDetails = sanitizeErrorDetails({
        ...(typeof taskRow.error_details === "object" && taskRow.error_details
          ? (taskRow.error_details as Record<string, unknown>)
          : {}),
        task_status: taskRow.status,
        error_stage: taskRow.error_stage,
        retry_count: taskRow.retry_count ?? 0,
        scheduled_publish_at: taskRow.scheduled_publish_at,
        raw_task_error: taskRow.error_message,
      });
    }

    const sanitizedClientDiag = sanitizeErrorDetails(
      (clean.diagnosticPayload as Record<string, unknown>) || {}
    );

    const combinedPayload =
      sanitizeErrorDetails({
        ...(sanitizedClientDiag || {}),
        ...(verifiedTaskDetails || {}),
        submitted_at: new Date().toISOString(),
        report_type: clean.reportType,
      }) || {};

    const finalErrorSummary =
      clean.reportType === "bug"
        ? redactInlineTokens(clean.errorSummary, 2000)
        : null;
    const finalUserNote = redactInlineTokens(clean.userNote, 4000) || clean.userNote.trim();

    if (clean.reportType === "bug" && !verifiedErrorCode && finalErrorSummary && verifiedPlatform) {
      verifiedErrorCode = inferPlatformErrorCode(verifiedPlatform, finalErrorSummary);
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("error_reports")
      .insert({
        user_id: user.id,
        report_type: clean.reportType,
        task_id: clean.taskId,
        platform: verifiedPlatform,
        channel_name: verifiedChannelName,
        route: clean.route?.trim() || "/feedback",
        error_code: clean.reportType === "bug" ? verifiedErrorCode : null,
        title: clean.title.trim(),
        error_summary: finalErrorSummary,
        user_note: finalUserNote,
        diagnostic_payload: combinedPayload,
        status: "open",
      })
      .select(ERROR_REPORT_COLUMNS)
      .single();

    if (insertErr || !inserted) {
      console.error("[Feedback] Insert failed:", insertErr);
      return {
        success: false,
        error: insertErr?.message || "Could not submit your report. Please try again.",
      };
    }

    revalidatePath("/feedback");
    revalidatePath("/admin");
    return {
      success: true,
      report: inserted as ErrorReport,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to submit report.";
    console.error("[Feedback] Unexpected exception submitting report:", err);
    return {
      success: false,
      error: errMsg,
    };
  }
}
