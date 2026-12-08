import type { UserApprovalStatus, UserRole } from "@/types/database";

export const PROFILE_ACCESS_SELECT =
  "id, email, full_name, role, approval_status, email_confirmed_at, access_starts_at, access_expires_at, restriction_reason";

export interface ProfileAccessRow {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  approval_status: UserApprovalStatus;
  email_confirmed_at: string | null;
  access_starts_at: string | null;
  access_expires_at: string | null;
  restriction_reason: string | null;
}

export type UserAccessReason =
  | "allowed"
  | "missing_profile"
  | "unverified_email"
  | "pending_approval"
  | "rejected"
  | "suspended"
  | "not_yet_active"
  | "expired";

export interface UserAccessState {
  allowed: boolean;
  isAdmin: boolean;
  reason: UserAccessReason;
  approvalStatus: UserApprovalStatus | null;
  emailConfirmedAt: string | null;
  accessStartsAt: string | null;
  accessExpiresAt: string | null;
  restrictionReason: string | null;
  allowlistedAdmin: boolean;
}

/**
 * Parses comma-separated ADMIN_EMAILS env var safely for Edge & Node runtimes.
 */
export function getAllowlistedAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || "";
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowlistedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAllowlistedAdminEmails().includes(normalized);
}

/**
 * Evaluates whether an authenticated Supabase user is allowed into the workspace.
 * Pure & deterministic so Edge middleware, Server Actions, and API routes enforce identical rules.
 */
export function evaluateProfileAccess(params: {
  userEmail?: string | null;
  userEmailConfirmedAt?: string | null;
  profile?: ProfileAccessRow | null;
  now?: Date;
}): UserAccessState {
  const now = params.now ?? new Date();
  const profile = params.profile ?? null;
  const effectiveEmail = profile?.email || params.userEmail || null;
  const allowlistedAdmin = isAllowlistedAdminEmail(effectiveEmail);
  const effectiveConfirmedAt =
    profile?.email_confirmed_at || params.userEmailConfirmedAt || null;

  const isAdmin = Boolean(profile?.role === "admin" || allowlistedAdmin);

  if (!effectiveConfirmedAt) {
    return {
      allowed: false,
      isAdmin,
      reason: "unverified_email",
      approvalStatus: profile?.approval_status ?? "pending",
      emailConfirmedAt: null,
      accessStartsAt: profile?.access_starts_at ?? null,
      accessExpiresAt: profile?.access_expires_at ?? null,
      restrictionReason: profile?.restriction_reason ?? null,
      allowlistedAdmin,
    };
  }

  // Env-allowlisted Super Admins cannot lock themselves out if DB approval_status
  // is still pending before first admin bootstrap sync.
  if (allowlistedAdmin) {
    return {
      allowed: true,
      isAdmin: true,
      reason: "allowed",
      approvalStatus: "approved",
      emailConfirmedAt: effectiveConfirmedAt,
      accessStartsAt: profile?.access_starts_at ?? null,
      accessExpiresAt: profile?.access_expires_at ?? null,
      restrictionReason: null,
      allowlistedAdmin: true,
    };
  }

  if (!profile) {
    return {
      allowed: false,
      isAdmin: false,
      reason: "missing_profile",
      approvalStatus: null,
      emailConfirmedAt: effectiveConfirmedAt,
      accessStartsAt: null,
      accessExpiresAt: null,
      restrictionReason: null,
      allowlistedAdmin: false,
    };
  }

  if (profile.approval_status === "pending") {
    return {
      allowed: false,
      isAdmin,
      reason: "pending_approval",
      approvalStatus: profile.approval_status,
      emailConfirmedAt: effectiveConfirmedAt,
      accessStartsAt: profile.access_starts_at,
      accessExpiresAt: profile.access_expires_at,
      restrictionReason: profile.restriction_reason,
      allowlistedAdmin: false,
    };
  }

  if (profile.approval_status === "rejected") {
    return {
      allowed: false,
      isAdmin,
      reason: "rejected",
      approvalStatus: profile.approval_status,
      emailConfirmedAt: effectiveConfirmedAt,
      accessStartsAt: profile.access_starts_at,
      accessExpiresAt: profile.access_expires_at,
      restrictionReason: profile.restriction_reason,
      allowlistedAdmin: false,
    };
  }

  if (profile.approval_status === "suspended") {
    return {
      allowed: false,
      isAdmin,
      reason: "suspended",
      approvalStatus: profile.approval_status,
      emailConfirmedAt: effectiveConfirmedAt,
      accessStartsAt: profile.access_starts_at,
      accessExpiresAt: profile.access_expires_at,
      restrictionReason: profile.restriction_reason,
      allowlistedAdmin: false,
    };
  }

  const nowMs = now.getTime();
  if (profile.access_starts_at) {
    const startMs = Date.parse(profile.access_starts_at);
    if (!Number.isFinite(startMs) || nowMs < startMs) {
      return {
        allowed: false,
        isAdmin,
        reason: "not_yet_active",
        approvalStatus: profile.approval_status,
        emailConfirmedAt: effectiveConfirmedAt,
        accessStartsAt: profile.access_starts_at,
        accessExpiresAt: profile.access_expires_at,
        restrictionReason: profile.restriction_reason,
        allowlistedAdmin: false,
      };
    }
  }

  if (profile.access_expires_at) {
    const endMs = Date.parse(profile.access_expires_at);
    if (!Number.isFinite(endMs) || nowMs > endMs) {
      return {
        allowed: false,
        isAdmin,
        reason: "expired",
        approvalStatus: profile.approval_status,
        emailConfirmedAt: effectiveConfirmedAt,
        accessStartsAt: profile.access_starts_at,
        accessExpiresAt: profile.access_expires_at,
        restrictionReason: profile.restriction_reason,
        allowlistedAdmin: false,
      };
    }
  }

  return {
    allowed: true,
    isAdmin,
    reason: "allowed",
    approvalStatus: profile.approval_status,
    emailConfirmedAt: effectiveConfirmedAt,
    accessStartsAt: profile.access_starts_at,
    accessExpiresAt: profile.access_expires_at,
    restrictionReason: profile.restriction_reason,
    allowlistedAdmin: false,
  };
}

export function formatAccessDeniedMessage(state: UserAccessState): string {
  switch (state.reason) {
    case "unverified_email":
      return "Please confirm your email address via the verification link before continuing.";
    case "pending_approval":
      return "Your account is awaiting administrator approval.";
    case "rejected":
      return "Your access request was declined by an administrator.";
    case "suspended":
      return "Your account access has been suspended by an administrator.";
    case "not_yet_active":
      return "Your account access window has not started yet.";
    case "expired":
      return "Your scheduled account access period has expired.";
    default:
      return "Account access is currently restricted.";
  }
}
