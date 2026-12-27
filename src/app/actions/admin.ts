"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdminUser } from "@/lib/security/access-control";
import { isAllowlistedAdminEmail } from "@/lib/security/access-policy";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
  parseBody,
  adminUserDecisionSchema,
  adminAccessWindowSchema,
  adminIgRequestActionSchema,
  adminFbRequestActionSchema,
  adminRoleChangeSchema,
  adminErrorReportUpdateSchema,
} from "@/lib/validation/schemas";
import { sanitizeErrorDetails } from "@/lib/utils/error-sanitizer";
import type {
  Profile,
  InstagramTesterRequest,
  FacebookTesterRequest,
  UserApprovalStatus,
  ErrorReport,
  ErrorReportStatus,
  Platform,
} from "@/types/database";

export interface AdminUserRow extends Profile {
  providers: string[];
  isAllowlistedAdmin: boolean;
}

export interface AdminIgRequestRow extends InstagramTesterRequest {
  user_email: string;
  user_name: string | null;
}

export interface AdminFbRequestRow extends FacebookTesterRequest {
  user_email: string;
  user_name: string | null;
}

export interface AdminAuditLogRow {
  id: string;
  admin_id: string | null;
  admin_email: string | null;
  action: string;
  target_user_id: string | null;
  target_email: string | null;
  target_request_id: string | null;
  target_report_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminErrorReportRow extends ErrorReport {
  user_email: string;
  user_name: string | null;
}

export interface AdminFailedTaskRow {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string | null;
  platform: Platform;
  channel_name: string;
  video_title: string;
  error_code: string | null;
  error_stage: string | null;
  error_message: string | null;
  error_details: Record<string, unknown> | null;
  retry_count: number;
  scheduled_publish_at: string | null;
  created_at: string;
}

export interface AdminDashboardData {
  currentAdminId: string;
  users: AdminUserRow[];
  igRequests: AdminIgRequestRow[];
  fbRequests: AdminFbRequestRow[];
  auditLogs: AdminAuditLogRow[];
  errorReports: AdminErrorReportRow[];
  failedTasks: AdminFailedTaskRow[];
  metaAppRolesUrl: string;
}

function getMetaAppRolesUrl(): string {
  const appId =
    process.env.META_APP_ID?.trim() ||
    process.env.INSTAGRAM_APP_ID?.trim() ||
    process.env.FACEBOOK_APP_ID?.trim();
  if (
    appId &&
    appId !== "placeholder-meta-app-id" &&
    appId !== "placeholder-instagram-app-id" &&
    appId !== "placeholder-facebook-app-id" &&
    /^\d+$/.test(appId)
  ) {
    return `https://developers.facebook.com/apps/${appId}/roles/roles/`;
  }
  return "https://developers.facebook.com/apps/";
}

async function writeAdminAuditLog(params: {
  adminId: string;
  action: string;
  targetUserId?: string | null;
  targetRequestId?: string | null;
  targetReportId?: string | null;
  details?: Record<string, unknown>;
}) {
  try {
    const admin = createAdminClient();
    const { error: auditErr } = await admin.from("admin_audit_logs").insert({
      admin_id: params.adminId,
      action: params.action,
      target_user_id: params.targetUserId ?? null,
      target_request_id: params.targetRequestId ?? null,
      target_report_id: params.targetReportId ?? null,
      details: params.details ?? {},
    });
    if (auditErr) {
      console.error("[Admin Audit] Insert failed:", auditErr);
    }
  } catch (err) {
    console.error("[Admin Audit] Failed to write audit log:", err);
  }
}

export async function getAdminDashboardDataAction(): Promise<{
  success: boolean;
  data?: AdminDashboardData;
  error?: string;
}> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.UPLOAD_PROXY,
    `admin:${auth.user.id}:dashboard`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Too many admin console refreshes. Please wait ${rl.retryAfterSeconds}s.`,
    };
  }

  try {
    const admin = createAdminClient();

    const PAGE_SIZE = 1000;
    const MAX_ADMIN_PAGES = 10;

    const fetchPaginatedRows = async <T>(
      table: string,
      columns: string,
      maxPages = MAX_ADMIN_PAGES
    ): Promise<T[]> => {
      const all: T[] = [];
      for (let page = 0; page < maxPages; page++) {
        const from = page * PAGE_SIZE;
        const { data, error } = await admin
          .from(table)
          .select(columns)
          .order("created_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const batch = (data as T[]) || [];
        all.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return all;
    };

    const fetchAllAuthUsers = async () => {
      const all: Array<{
        id: string;
        app_metadata?: Record<string, unknown>;
        identities?: Array<{ provider?: string }>;
      }> = [];
      for (let page = 1; page <= MAX_ADMIN_PAGES; page++) {
        const { data, error } = await admin.auth.admin.listUsers({
          page,
          perPage: PAGE_SIZE,
        });
        if (error) {
          console.error("Failed to list Supabase auth users page:", page, error);
          break;
        }
        const batch = data?.users || [];
        all.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return all;
    };

    const [
      profilesList,
      requestsList,
      fbRequestsList,
      logsList,
      reportsList,
      failedTasksRes,
      authUsersList,
    ] = await Promise.all([
      fetchPaginatedRows<Profile>(
        "profiles",
        "id, email, full_name, avatar_url, role, approval_status, email_confirmed_at, access_starts_at, access_expires_at, restriction_reason, approved_by, approved_at, created_at, updated_at"
      ),
      fetchPaginatedRows<InstagramTesterRequest>(
        "instagram_tester_requests",
        "id, user_id, instagram_username, submitted_input, status, admin_note, invited_at, connected_at, reviewed_by, created_at, updated_at"
      ),
      fetchPaginatedRows<FacebookTesterRequest>(
        "facebook_tester_requests",
        "id, user_id, facebook_profile_id, submitted_input, status, admin_note, invited_at, connected_at, reviewed_by, created_at, updated_at"
      ),
      fetchPaginatedRows<any>(
        "admin_audit_logs",
        "id, admin_id, action, target_user_id, target_request_id, target_report_id, details, created_at"
      ),
      fetchPaginatedRows<ErrorReport>(
        "error_reports",
        "id, user_id, report_type, task_id, platform, channel_name, route, error_code, title, error_summary, user_note, diagnostic_payload, status, admin_note, resolved_by, resolved_at, created_at, updated_at"
      ),
      admin
        .from("publish_tasks")
        .select(`
          id,
          user_id,
          status,
          error_code,
          error_stage,
          error_message,
          error_details,
          retry_count,
          scheduled_publish_at,
          created_at,
          social_accounts (
            account_name,
            platform
          ),
          video_drafts (
            title
          )
        `)
        .or("status.eq.failed,error_message.not.is.null")
        .order("created_at", { ascending: false })
        .limit(300),
      fetchAllAuthUsers(),
    ]);

    if (failedTasksRes.error) {
      console.warn("[Admin] Failed loading failed publish_tasks:", failedTasksRes.error);
    }

    const providerMap = new Map<string, string[]>();
    for (const authUser of authUsersList) {
      const providers = Array.isArray(authUser.app_metadata?.providers)
        ? (authUser.app_metadata.providers as string[])
        : authUser.identities
            ?.map((i) => i.provider)
            .filter((p): p is string => Boolean(p)) || [];
      providerMap.set(authUser.id, Array.from(new Set(providers)));
    }

    const profileMap = new Map<string, Profile>();
    const users: AdminUserRow[] = profilesList.map((p) => {
      profileMap.set(p.id, p);
      return {
        ...p,
        providers: providerMap.get(p.id) || [],
        isAllowlistedAdmin: isAllowlistedAdminEmail(p.email),
      };
    });

    const igRequests: AdminIgRequestRow[] = requestsList.map((req) => {
      const owner = profileMap.get(req.user_id);
      return {
        ...req,
        user_email: owner?.email || "Unknown user",
        user_name: owner?.full_name || null,
      };
    });

    const fbRequests: AdminFbRequestRow[] = fbRequestsList.map((req) => {
      const owner = profileMap.get(req.user_id);
      return {
        ...req,
        user_email: owner?.email || "Unknown user",
        user_name: owner?.full_name || null,
      };
    });

    const auditLogs: AdminAuditLogRow[] = logsList.map((log) => ({
      id: log.id,
      admin_id: log.admin_id,
      admin_email: log.admin_id ? profileMap.get(log.admin_id)?.email || null : null,
      action: log.action,
      target_user_id: log.target_user_id,
      target_email: log.target_user_id
        ? profileMap.get(log.target_user_id)?.email || null
        : null,
      target_request_id: log.target_request_id,
      target_report_id: log.target_report_id ?? null,
      details: (log.details as Record<string, unknown>) || {},
      created_at: log.created_at,
    }));

    const errorReports: AdminErrorReportRow[] = reportsList.map((rep) => {
      const owner = profileMap.get(rep.user_id);
      return {
        ...rep,
        diagnostic_payload:
          sanitizeErrorDetails(rep.diagnostic_payload as Record<string, unknown>) || {},
        user_email: owner?.email || "Unknown user",
        user_name: owner?.full_name || null,
      };
    });

    const failedTasks: AdminFailedTaskRow[] = ((failedTasksRes.data as any[]) || []).map((t) => {
      const owner = profileMap.get(t.user_id);
      const accountRel = Array.isArray(t.social_accounts)
        ? t.social_accounts[0]
        : t.social_accounts;
      const draftRel = Array.isArray(t.video_drafts)
        ? t.video_drafts[0]
        : t.video_drafts;

      return {
        id: t.id,
        user_id: t.user_id,
        user_email: owner?.email || "Unknown user",
        user_name: owner?.full_name || null,
        platform: (accountRel?.platform || "youtube") as Platform,
        channel_name: accountRel?.account_name || "Connected Channel",
        video_title: draftRel?.title || "Untitled Video",
        error_code: t.error_code ?? null,
        error_stage: t.error_stage ?? null,
        error_message: t.error_message ?? null,
        error_details: sanitizeErrorDetails(
          t.error_details as Record<string, unknown> | null | undefined
        ),
        retry_count: t.retry_count ?? 0,
        scheduled_publish_at: t.scheduled_publish_at ?? null,
        created_at: t.created_at,
      };
    });

    return {
      success: true,
      data: {
        currentAdminId: auth.user.id,
        users,
        igRequests,
        fbRequests,
        auditLogs,
        errorReports,
        failedTasks,
        metaAppRolesUrl: getMetaAppRolesUrl(),
      },
    };
  } catch (err: any) {
    console.error("[Admin] Error loading dashboard data:", err);
    return {
      success: false,
      error: err?.message || "Failed to load admin console data.",
    };
  }
}

export async function updateUserApprovalAction(input: {
  targetUserId: string;
  action: "approve" | "reject" | "suspend";
  reason?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:user_decision`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before making more changes.`,
    };
  }

  const parsed = parseBody(adminUserDecisionSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { targetUserId, action, reason } = parsed.data;
  if (targetUserId === auth.user.id && action !== "approve") {
    return {
      success: false,
      error: "You cannot suspend or reject your own administrator account.",
    };
  }

  const admin = createAdminClient();
  const { data: target, error: targetErr } = await admin
    .from("profiles")
    .select("id, email, role, approval_status, email_confirmed_at, access_expires_at")
    .eq("id", targetUserId)
    .single();

  if (targetErr || !target) {
    return { success: false, error: "User profile not found." };
  }

  if (action !== "approve" && isAllowlistedAdminEmail(target.email)) {
    return {
      success: false,
      error: "Allowlisted Super Admin accounts cannot be suspended or rejected.",
    };
  }

  if (action === "approve" && !target.email_confirmed_at) {
    return {
      success: false,
      error: "This user has not confirmed their email address yet.",
    };
  }

  const statusMap: Record<"approve" | "reject" | "suspend", UserApprovalStatus> = {
    approve: "approved",
    reject: "rejected",
    suspend: "suspended",
  };

  const now = new Date().toISOString();
  const nextStatus = statusMap[action];
  const updatePayload: Record<string, unknown> = {
    approval_status: nextStatus,
    restriction_reason: action === "approve" ? null : reason?.trim() || null,
    updated_at: now,
  };

  let clearedExpiredWindow = false;
  if (action === "approve") {
    updatePayload.approved_by = auth.user.id;
    updatePayload.approved_at = now;
    if (target.access_expires_at && Date.parse(target.access_expires_at) <= Date.now()) {
      updatePayload.access_starts_at = null;
      updatePayload.access_expires_at = null;
      clearedExpiredWindow = true;
    }
  }

  const { error: updateErr } = await admin
    .from("profiles")
    .update(updatePayload)
    .eq("id", targetUserId);

  if (updateErr) {
    console.error("[Admin] Failed updating user approval:", updateErr.message);
    return { success: false, error: "Could not update user approval status." };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: `user_${action}`,
    targetUserId,
    details: {
      previous_status: target.approval_status,
      new_status: nextStatus,
      cleared_expired_window: clearedExpiredWindow,
      reason: reason?.trim() || null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/account-status");
  return { success: true };
}

export async function updateUserAccessWindowAction(input: {
  targetUserId: string;
  mode: "unlimited" | "until_date" | "custom_range";
  startsAt?: string | null;
  expiresAt?: string | null;
  reason?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:access_window`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before updating access windows.`,
    };
  }

  const parsed = parseBody(adminAccessWindowSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { targetUserId, mode, startsAt, expiresAt, reason } = parsed.data;
  if (targetUserId === auth.user.id && mode !== "unlimited") {
    return {
      success: false,
      error: "You cannot place a date restriction on your own administrator account.",
    };
  }

  const admin = createAdminClient();
  const { data: target, error: targetErr } = await admin
    .from("profiles")
    .select("id, email, approval_status, email_confirmed_at")
    .eq("id", targetUserId)
    .single();

  if (targetErr || !target) {
    return { success: false, error: "User profile not found." };
  }

  if (!target.email_confirmed_at) {
    return {
      success: false,
      error: "User must confirm their email address before granting an access window.",
    };
  }

  if (mode !== "unlimited" && isAllowlistedAdminEmail(target.email)) {
    return {
      success: false,
      error: "Allowlisted Super Admin accounts cannot be date-restricted.",
    };
  }

  const nextStartsAt = mode === "custom_range" ? startsAt || null : null;
  const nextExpiresAt = mode === "unlimited" ? null : expiresAt || null;
  const now = new Date().toISOString();

  const { error: updateErr } = await admin
    .from("profiles")
    .update({
      approval_status: "approved",
      approved_by: auth.user.id,
      approved_at: now,
      access_starts_at: nextStartsAt,
      access_expires_at: nextExpiresAt,
      restriction_reason: reason?.trim() || null,
      updated_at: now,
    })
    .eq("id", targetUserId);

  if (updateErr) {
    console.error("[Admin] Failed updating user access window:", updateErr.message);
    return { success: false, error: "Could not update user access window." };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: "user_access_window_updated",
    targetUserId,
    details: {
      mode,
      access_starts_at: nextStartsAt,
      access_expires_at: nextExpiresAt,
      reason: reason?.trim() || null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/account-status");
  return { success: true };
}

export async function updateInstagramTesterRequestAction(input: {
  requestId: string;
  status: "invite_sent" | "rejected";
  note?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:ig_req_update`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before updating requests.`,
    };
  }

  const parsed = parseBody(adminIgRequestActionSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { requestId, status, note } = parsed.data;
  const admin = createAdminClient();

  const { data: reqRow, error: reqErr } = await admin
    .from("instagram_tester_requests")
    .select("id, user_id, instagram_username, status")
    .eq("id", requestId)
    .single();

  if (reqErr || !reqRow) {
    return { success: false, error: "Instagram tester request not found." };
  }

  if (reqRow.status === "connected") {
    return {
      success: false,
      error: `@${reqRow.instagram_username} is already connected.`,
    };
  }

  const now = new Date().toISOString();
  const { error: updateErr } = await admin
    .from("instagram_tester_requests")
    .update({
      status,
      invited_at: status === "invite_sent" ? now : null,
      reviewed_by: auth.user.id,
      admin_note: note?.trim() || null,
      updated_at: now,
    })
    .eq("id", requestId);

  if (updateErr) {
    console.error("[Admin] Failed updating Instagram tester request:", updateErr.message);
    return { success: false, error: "Could not update Instagram tester request." };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: `ig_tester_${status}`,
    targetUserId: reqRow.user_id,
    targetRequestId: reqRow.id,
    details: {
      instagram_username: reqRow.instagram_username,
      previous_status: reqRow.status,
      new_status: status,
      note: note?.trim() || null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/channels");
  revalidatePath("/dashboard");
  return { success: true };
}

export async function updateFacebookTesterRequestAction(input: {
  requestId: string;
  status: "invite_sent" | "connected" | "rejected";
  note?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:fb_req_update`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before updating requests.`,
    };
  }

  const parsed = parseBody(adminFbRequestActionSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { requestId, status, note } = parsed.data;
  const admin = createAdminClient();

  const { data: reqRow, error: reqErr } = await admin
    .from("facebook_tester_requests")
    .select("id, user_id, facebook_profile_id, status, invited_at")
    .eq("id", requestId)
    .single();

  if (reqErr || !reqRow) {
    return { success: false, error: "Facebook tester request not found." };
  }

  const allowedTransitions: Record<string, Array<"invite_sent" | "connected" | "rejected">> = {
    pending_admin: ["invite_sent", "rejected"],
    invite_sent: ["connected", "rejected"],
    connected: [],
    rejected: [],
  };

  if (!allowedTransitions[reqRow.status]?.includes(status)) {
    return {
      success: false,
      error: `Cannot move request from "${reqRow.status}" to "${status}".`,
    };
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateErr } = await admin
    .from("facebook_tester_requests")
    .update({
      status,
      invited_at:
        status === "invite_sent"
          ? now
          : status === "connected"
          ? reqRow.invited_at || now
          : reqRow.invited_at,
      connected_at: status === "connected" ? now : null,
      reviewed_by: auth.user.id,
      admin_note: note?.trim() || null,
      updated_at: now,
    })
    .eq("id", requestId)
    .eq("status", reqRow.status)
    .select("id")
    .maybeSingle();

  if (updateErr) {
    console.error("[Admin] Failed updating Facebook tester request:", updateErr.message);
    return { success: false, error: "Could not update Facebook tester request." };
  }

  if (!updated) {
    return {
      success: false,
      error: "Request status changed concurrently. Refresh and try again.",
    };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: `fb_tester_${status}`,
    targetUserId: reqRow.user_id,
    details: {
      facebook_request_id: reqRow.id,
      facebook_profile_id: reqRow.facebook_profile_id,
      previous_status: reqRow.status,
      new_status: status,
      note: note?.trim() || null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/channels");
  revalidatePath("/dashboard");
  return { success: true };
}

/**
 * Grants or revokes database `admin` role for an account (e.g. when offboarding an
 * administrator removed from the `ADMIN_EMAILS` env allowlist).
 */
export async function updateUserRoleAction(input: {
  targetUserId: string;
  role: "user" | "admin";
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:role_change`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before updating roles.`,
    };
  }

  const parsed = parseBody(adminRoleChangeSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { targetUserId, role } = parsed.data;
  if (targetUserId === auth.user.id && role !== "admin") {
    return {
      success: false,
      error: "You cannot demote your own active administrator account.",
    };
  }

  const admin = createAdminClient();
  const { data: target, error: targetErr } = await admin
    .from("profiles")
    .select("id, email, role, approval_status, email_confirmed_at")
    .eq("id", targetUserId)
    .single();

  if (targetErr || !target) {
    return { success: false, error: "User profile not found." };
  }

  if (role === "user" && isAllowlistedAdminEmail(target.email)) {
    return {
      success: false,
      error:
        "This email is listed in ADMIN_EMAILS. Remove it from ADMIN_EMAILS before demoting its DB role.",
    };
  }

  if (
    role === "admin" &&
    (!target.email_confirmed_at || target.approval_status !== "approved")
  ) {
    return {
      success: false,
      error: "Only email-confirmed, approved users can be granted admin role.",
    };
  }

  if (target.role === role) {
    return { success: true };
  }

  const { error: updateErr } = await admin
    .from("profiles")
    .update({
      role,
      updated_at: new Date().toISOString(),
    })
    .eq("id", targetUserId);

  if (updateErr) {
    console.error("[Admin] Failed updating user role:", updateErr.message);
    return { success: false, error: "Could not update user role." };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: role === "admin" ? "user_promoted_admin" : "user_demoted_user",
    targetUserId,
    details: {
      previous_role: target.role,
      new_role: role,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Updates triage status and optional admin note for a user-submitted Bug Report or Feature Request.
 */
export async function updateErrorReportStatusAction(input: {
  reportId: string;
  status: ErrorReportStatus;
  adminNote?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminUser();
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const rl = await checkRateLimit(
    RATE_LIMITS.DRAFT_MUTATION,
    `admin:${auth.user.id}:report_triage`
  );
  if (!rl.allowed) {
    return {
      success: false,
      error: `Please wait ${rl.retryAfterSeconds}s before updating more reports.`,
    };
  }

  const parsed = parseBody(adminErrorReportUpdateSchema, input);
  if (!parsed.success) {
    return { success: false, error: parsed.error };
  }

  const { reportId, status, adminNote } = parsed.data;
  const admin = createAdminClient();

  const { data: existing, error: fetchErr } = await admin
    .from("error_reports")
    .select("id, user_id, report_type, status, title")
    .eq("id", reportId)
    .single();

  if (fetchErr || !existing) {
    return { success: false, error: "Feedback report not found." };
  }

  const now = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status,
    admin_note: adminNote?.trim() || null,
    updated_at: now,
  };

  if (status === "resolved") {
    updatePayload.resolved_by = auth.user.id;
    updatePayload.resolved_at = now;
  } else {
    updatePayload.resolved_by = null;
    updatePayload.resolved_at = null;
  }

  const { error: updateErr } = await admin
    .from("error_reports")
    .update(updatePayload)
    .eq("id", reportId);

  if (updateErr) {
    console.error("[Admin] Failed updating error report status:", updateErr.message);
    return { success: false, error: "Could not update report status." };
  }

  await writeAdminAuditLog({
    adminId: auth.user.id,
    action: `error_report_${status}`,
    targetUserId: existing.user_id,
    targetReportId: existing.id,
    details: {
      report_type: existing.report_type,
      previous_status: existing.status,
      new_status: status,
      title: String(existing.title).slice(0, 120),
      admin_note: adminNote?.trim() || null,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/feedback");
  return { success: true };
}
