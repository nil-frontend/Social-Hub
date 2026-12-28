"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import {
  Users,
  Instagram,
  ShieldAlert,
  CheckCircle2,
  Clock,
  CalendarClock,
  Copy,
  ExternalLink,
  Search,
  Ban,
  Check,
  X,
  History,
  Send,
  Bug,
} from "lucide-react";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { AppleInput } from "@/components/ui/apple/input";
import { LocalTime } from "@/components/ui/local-time";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { AdminReportsTab } from "@/components/admin/admin-reports-tab";
import { buildSafeInstagramProfileUrl } from "@/lib/meta/instagram-handle";
import {
  buildSafeFacebookProfileUrl,
  formatFacebookProfileDisplay,
} from "@/lib/meta/facebook-profile";
import { formatClientActionError } from "@/lib/utils/server-action-error";
import {
  updateUserApprovalAction,
  updateUserAccessWindowAction,
  updateInstagramTesterRequestAction,
  updateFacebookTesterRequestAction,
  updateUserRoleAction,
  type AdminDashboardData,
  type AdminUserRow,
  type AdminIgRequestRow,
  type AdminFbRequestRow,
} from "@/app/actions/admin";

interface AdminConsoleProps {
  initialData: AdminDashboardData;
}

type MainTab = "users" | "instagram" | "facebook" | "reports" | "audit";
type UserFilter =
  | "pending_verified"
  | "approved"
  | "restricted"
  | "unverified"
  | "all";
type IgFilter = "pending_admin" | "invite_sent" | "connected" | "rejected" | "all";

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function getEffectiveUserCategory(u: AdminUserRow): {
  label: string;
  variant: "success" | "warning" | "error" | "neutral";
  isExpiredOrFuture: boolean;
} {
  if (!u.email_confirmed_at) {
    return { label: "Email Unverified", variant: "neutral", isExpiredOrFuture: false };
  }
  if (u.approval_status === "pending") {
    return { label: "Pending Approval", variant: "warning", isExpiredOrFuture: false };
  }
  if (u.approval_status === "rejected") {
    return { label: "Declined", variant: "error", isExpiredOrFuture: false };
  }
  if (u.approval_status === "suspended") {
    return { label: "Suspended", variant: "error", isExpiredOrFuture: false };
  }

  const now = Date.now();
  if (u.access_starts_at && now < Date.parse(u.access_starts_at)) {
    return { label: "Scheduled Start", variant: "neutral", isExpiredOrFuture: true };
  }
  if (u.access_expires_at && now > Date.parse(u.access_expires_at)) {
    return { label: "Access Expired", variant: "error", isExpiredOrFuture: true };
  }
  if (u.access_expires_at || u.access_starts_at) {
    return { label: "Approved (Timed)", variant: "success", isExpiredOrFuture: false };
  }
  return { label: "Approved", variant: "success", isExpiredOrFuture: false };
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({ initialData }) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [mainTab, setMainTab] = useState<MainTab>("users");
  const [userFilter, setUserFilter] = useState<UserFilter>("pending_verified");
  const [igFilter, setIgFilter] = useState<IgFilter>("pending_admin");
  const [fbFilter, setFbFilter] = useState<IgFilter>("pending_admin");
  const [search, setSearch] = useState("");

  const [adminPageSize, setAdminPageSize] = useState(20);
  const [userPage, setUserPage] = useState(1);
  const [igPage, setIgPage] = useState(1);
  const [fbPage, setFbPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);

  const handleAdminPageSizeChange = (nextSize: number) => {
    setAdminPageSize(nextSize);
    setUserPage(1);
    setIgPage(1);
    setFbPage(1);
    setAuditPage(1);
  };

  // Access Window Modal State
  const [windowModalUser, setWindowModalUser] = useState<AdminUserRow | null>(null);
  const [windowMode, setWindowMode] = useState<"unlimited" | "until_date" | "custom_range">(
    "until_date"
  );
  const [startsAtInput, setStartsAtInput] = useState("");
  const [expiresAtInput, setExpiresAtInput] = useState("");
  const [windowReason, setWindowReason] = useState("");

  // Reject / Suspend Modal State
  const [decisionModal, setDecisionModal] = useState<{
    user: AdminUserRow;
    action: "reject" | "suspend";
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");

  // Reject IG Request Modal State
  const [igRejectModal, setIgRejectModal] = useState<AdminIgRequestRow | null>(null);
  const [igRejectNote, setIgRejectNote] = useState("");

  // Reject FB Request Modal State
  const [fbRejectModal, setFbRejectModal] = useState<AdminFbRequestRow | null>(null);
  const [fbRejectNote, setFbRejectNote] = useState("");

  useEffect(() => {
    if (!fbRejectModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isPending) {
        setFbRejectModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [fbRejectModal, isPending]);

  const {
    users,
    igRequests,
    fbRequests,
    auditLogs,
    errorReports,
    failedTasks,
    currentAdminId,
    metaAppRolesUrl,
  } = initialData;

  const kpis = useMemo(() => {
    const pendingApprovals = users.filter(
      (u) => u.email_confirmed_at && u.approval_status === "pending"
    ).length;
    const activeApproved = users.filter(
      (u) =>
        u.email_confirmed_at &&
        u.approval_status === "approved" &&
        !getEffectiveUserCategory(u).isExpiredOrFuture
    ).length;
    const restrictedOrExpired = users.filter(
      (u) =>
        u.approval_status === "suspended" ||
        u.approval_status === "rejected" ||
        getEffectiveUserCategory(u).isExpiredOrFuture
    ).length;
    const pendingIgInvites = igRequests.filter(
      (r) => r.status === "pending_admin"
    ).length;
    const pendingFbInvites = fbRequests.filter(
      (r) => r.status === "pending_admin"
    ).length;
    const openReports = errorReports.filter(
      (r) => r.status === "open" || r.status === "investigating"
    ).length;

    return {
      pendingApprovals,
      activeApproved,
      restrictedOrExpired,
      pendingIgInvites,
      pendingFbInvites,
      openReports,
    };
  }, [users, igRequests, fbRequests, errorReports]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q) {
        const hay = `${u.email} ${u.full_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const cat = getEffectiveUserCategory(u);
      switch (userFilter) {
        case "pending_verified":
          return Boolean(u.email_confirmed_at) && u.approval_status === "pending";
        case "approved":
          return u.approval_status === "approved" && !cat.isExpiredOrFuture;
        case "restricted":
          return (
            u.approval_status === "suspended" ||
            u.approval_status === "rejected" ||
            cat.isExpiredOrFuture
          );
        case "unverified":
          return !u.email_confirmed_at;
        default:
          return true;
      }
    });
  }, [users, userFilter, search]);

  const filteredIgRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return igRequests.filter((r) => {
      if (q) {
        const hay = `${r.instagram_username} ${r.user_email} ${
          r.user_name || ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (igFilter === "all") return true;
      return r.status === igFilter;
    });
  }, [igRequests, igFilter, search]);

  const filteredFbRequests = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^id:\s*/i, "");
    return fbRequests.filter((r) => {
      if (q) {
        const hay = `${r.facebook_profile_id} ${r.user_email} ${
          r.user_name || ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (fbFilter === "all") return true;
      return r.status === fbFilter;
    });
  }, [fbRequests, fbFilter, search]);

  const safeUserPage = Math.min(
    userPage,
    Math.max(1, Math.ceil(filteredUsers.length / adminPageSize))
  );
  const paginatedUsers = filteredUsers.slice(
    (safeUserPage - 1) * adminPageSize,
    safeUserPage * adminPageSize
  );

  const safeIgPage = Math.min(
    igPage,
    Math.max(1, Math.ceil(filteredIgRequests.length / adminPageSize))
  );
  const paginatedIgRequests = filteredIgRequests.slice(
    (safeIgPage - 1) * adminPageSize,
    safeIgPage * adminPageSize
  );

  const safeFbPage = Math.min(
    fbPage,
    Math.max(1, Math.ceil(filteredFbRequests.length / adminPageSize))
  );
  const paginatedFbRequests = filteredFbRequests.slice(
    (safeFbPage - 1) * adminPageSize,
    safeFbPage * adminPageSize
  );

  const safeAuditPage = Math.min(
    auditPage,
    Math.max(1, Math.ceil(auditLogs.length / adminPageSize))
  );
  const paginatedAuditLogs = auditLogs.slice(
    (safeAuditPage - 1) * adminPageSize,
    safeAuditPage * adminPageSize
  );

  const refreshData = () => {
    router.refresh();
  };

  const handleQuickApprove = (user: AdminUserRow) => {
    startTransition(async () => {
      try {
        const res = await updateUserApprovalAction({
          targetUserId: user.id,
          action: "approve",
        });
        if (!res.success) {
          toast.error(res.error || "Could not approve user.");
          return;
        }
        toast.success(`Approved ${user.email}`);
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not approve user."));
      }
    });
  };

  const handleToggleAdminRole = (user: AdminUserRow, nextRole: "admin" | "user") => {
    startTransition(async () => {
      try {
        const res = await updateUserRoleAction({
          targetUserId: user.id,
          role: nextRole,
        });
        if (!res.success) {
          toast.error(res.error || "Could not update user role.");
          return;
        }
        toast.success(
          nextRole === "admin"
            ? `Promoted ${user.email} to Admin`
            : `Demoted ${user.email} to Standard User`
        );
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not update user role."));
      }
    });
  };

  const handleConfirmDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal) return;
    startTransition(async () => {
      try {
        const res = await updateUserApprovalAction({
          targetUserId: decisionModal.user.id,
          action: decisionModal.action,
          reason: decisionReason.trim() || null,
        });
        if (!res.success) {
          toast.error(res.error || "Failed to update user status.");
          return;
        }
        toast.success(
          `${decisionModal.action === "suspend" ? "Suspended" : "Declined"} ${
            decisionModal.user.email
          }`
        );
        setDecisionModal(null);
        setDecisionReason("");
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Failed to update user status."));
      }
    });
  };

  const openWindowModal = (user: AdminUserRow) => {
    setWindowModalUser(user);
    if (user.access_starts_at && user.access_expires_at) {
      setWindowMode("custom_range");
    } else if (user.access_expires_at) {
      setWindowMode("until_date");
    } else {
      setWindowMode("unlimited");
    }
    setStartsAtInput(toDatetimeLocalValue(user.access_starts_at));
    setExpiresAtInput(toDatetimeLocalValue(user.access_expires_at));
    setWindowReason(user.restriction_reason || "");
  };

  const handleSaveWindow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!windowModalUser) return;

    const toIsoOrNull = (localVal: string) => {
      if (!localVal) return null;
      const d = new Date(localVal);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    };

    const startsIso = windowMode === "custom_range" ? toIsoOrNull(startsAtInput) : null;
    const expiresIso =
      windowMode === "unlimited" ? null : toIsoOrNull(expiresAtInput);

    startTransition(async () => {
      try {
        const res = await updateUserAccessWindowAction({
          targetUserId: windowModalUser.id,
          mode: windowMode,
          startsAt: startsIso,
          expiresAt: expiresIso,
          reason: windowReason.trim() || null,
        });
        if (!res.success) {
          toast.error(res.error || "Failed to save access window.");
          return;
        }
        toast.success(`Updated access window for ${windowModalUser.email}`);
        setWindowModalUser(null);
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Failed to save access window."));
      }
    });
  };

  const handleCopyHandle = async (username: string) => {
    try {
      await navigator.clipboard.writeText(username);
      toast.success(`Copied ${username} to clipboard`);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  const handleMarkIgInviteSent = (req: AdminIgRequestRow) => {
    startTransition(async () => {
      try {
        const res = await updateInstagramTesterRequestAction({
          requestId: req.id,
          status: "invite_sent",
        });
        if (!res.success) {
          toast.error(res.error || "Could not update request.");
          return;
        }
        toast.success(`Marked tester invite sent for @${req.instagram_username}`);
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not update request."));
      }
    });
  };

  const handleConfirmIgReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!igRejectModal) return;
    startTransition(async () => {
      try {
        const res = await updateInstagramTesterRequestAction({
          requestId: igRejectModal.id,
          status: "rejected",
          note: igRejectNote.trim() || null,
        });
        if (!res.success) {
          toast.error(res.error || "Could not decline request.");
          return;
        }
        toast.success(`Declined @${igRejectModal.instagram_username}`);
        setIgRejectModal(null);
        setIgRejectNote("");
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not decline request."));
      }
    });
  };

  const handleMarkFbStatus = (
    req: AdminFbRequestRow,
    status: "invite_sent" | "connected"
  ) => {
    startTransition(async () => {
      try {
        const res = await updateFacebookTesterRequestAction({
          requestId: req.id,
          status,
        });
        if (!res.success) {
          toast.error(res.error || "Could not update request.");
          return;
        }
        toast.success(
          status === "invite_sent"
            ? `Marked tester invite sent for ${formatFacebookProfileDisplay(req.facebook_profile_id)}`
            : `Marked ${formatFacebookProfileDisplay(req.facebook_profile_id)} connected`
        );
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not update request."));
      }
    });
  };

  const handleConfirmFbReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbRejectModal) return;
    startTransition(async () => {
      try {
        const res = await updateFacebookTesterRequestAction({
          requestId: fbRejectModal.id,
          status: "rejected",
          note: fbRejectNote.trim() || null,
        });
        if (!res.success) {
          toast.error(res.error || "Could not decline request.");
          return;
        }
        toast.success(
          `Declined ${formatFacebookProfileDisplay(fbRejectModal.facebook_profile_id)}`
        );
        setFbRejectModal(null);
        setFbRejectNote("");
        refreshData();
      } catch (err) {
        toast.error(formatClientActionError(err, "Could not decline request."));
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <AppleCard variant="canvas" className="p-4">
          <div className="flex items-center justify-between text-neutral-500 mb-1.5">
            <span className="text-[12px] font-medium">Pending Approvals</span>
            <Clock className="w-4 h-4 text-amber-600" strokeWidth={1.65} />
          </div>
          <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
            {kpis.pendingApprovals}
          </div>
          <p className="text-[11px] text-neutral-500 mt-1">
            Verified-email signups awaiting review
          </p>
        </AppleCard>

        <AppleCard variant="canvas" className="p-4">
          <div className="flex items-center justify-between text-neutral-500 mb-1.5">
            <span className="text-[12px] font-medium">Active Users</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" strokeWidth={1.65} />
          </div>
          <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
            {kpis.activeApproved}
          </div>
          <p className="text-[11px] text-neutral-500 mt-1">
            Currently within active access window
          </p>
        </AppleCard>

        <AppleCard variant="canvas" className="p-4">
          <div className="flex items-center justify-between text-neutral-500 mb-1.5">
            <span className="text-[12px] font-medium">Restricted / Expired</span>
            <ShieldAlert className="w-4 h-4 text-rose-600" strokeWidth={1.65} />
          </div>
          <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
            {kpis.restrictedOrExpired}
          </div>
          <p className="text-[11px] text-neutral-500 mt-1">
            Suspended, declined, scheduled, or expired
          </p>
        </AppleCard>

        <AppleCard variant="canvas" className="p-4">
          <div className="flex items-center justify-between text-neutral-500 mb-1.5">
            <span className="text-[12px] font-medium">Meta Tester Queue</span>
            <Instagram className="w-4 h-4 text-fuchsia-600" strokeWidth={1.65} />
          </div>
          <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
            {kpis.pendingIgInvites + kpis.pendingFbInvites}
          </div>
          <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            IG: {kpis.pendingIgInvites} &bull; FB: {kpis.pendingFbInvites} awaiting invite
          </p>
        </AppleCard>
      </div>

      {/* Top Tabs & Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center flex-wrap gap-1 p-1 bg-neutral-100 rounded-[6px] border border-neutral-200 w-full xl:w-fit max-w-full">
          <button
            type="button"
            onClick={() => setMainTab("users")}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
              mainTab === "users"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Users &amp; Approvals ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab("instagram")}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
              mainTab === "instagram"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Instagram className="w-3.5 h-3.5 text-fuchsia-600" />
            <span>IG Tester Queue ({igRequests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab("facebook")}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
              mainTab === "facebook"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />
            <span>FB Tester Queue ({fbRequests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab("reports")}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
              mainTab === "reports"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Bug className="w-3.5 h-3.5 text-rose-600" />
            <span>
              Errors &amp; Reports ({kpis.openReports}/{errorReports.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab("audit")}
            className={`px-3 py-1.5 rounded-[4px] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
              mainTab === "audit"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Audit Log ({auditLogs.length})</span>
          </button>
        </div>

        {mainTab !== "audit" && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setUserPage(1);
                setIgPage(1);
                setFbPage(1);
              }}
              placeholder={
                mainTab === "users"
                  ? "Search user email or name..."
                  : mainTab === "facebook"
                  ? "Search FB Profile ID or user email..."
                  : mainTab === "reports"
                  ? "Search bug, code, user, or channel..."
                  : "Search @handle or user email..."
              }
              className="w-full h-8 pl-8 pr-3 rounded-[6px] border border-neutral-200 bg-white text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-400"
            />
          </div>
        )}
      </div>

      {/* TAB 1: USERS & APPROVALS */}
      {mainTab === "users" && (
        <AppleCard variant="canvas" className="overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "pending_verified", label: "Pending Approval" },
                { id: "approved", label: "Approved" },
                { id: "restricted", label: "Restricted / Expired" },
                { id: "unverified", label: "Email Unverified" },
                { id: "all", label: "All Users" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setUserFilter(f.id);
                  setUserPage(1);
                }}
                className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                  userFilter === f.id
                    ? "bg-neutral-900 text-white"
                    : "bg-white border border-neutral-200 text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              No user accounts match this filter.
            </div>
          ) : (
            <>
              <div className="divide-y divide-neutral-200">
                {paginatedUsers.map((u) => {
                const cat = getEffectiveUserCategory(u);
                const isSelf = u.id === currentAdminId;
                const isProtectedSuperAdmin = isSelf || u.isAllowlistedAdmin;
                const isGoogle = u.providers.includes("google");

                return (
                  <div
                    key={u.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-neutral-900 truncate">
                          {u.email}
                        </span>
                        {u.full_name && (
                          <span className="text-xs text-neutral-500 truncate">
                            ({u.full_name})
                          </span>
                        )}
                        <AppleBadge variant={cat.variant} size="sm">
                          {cat.label}
                        </AppleBadge>
                        {(u.role === "admin" || u.isAllowlistedAdmin) && (
                          <AppleBadge variant="neutral" size="sm">
                            Admin
                          </AppleBadge>
                        )}
                        <AppleBadge variant="neutral" size="sm">
                          {isGoogle ? "Google" : "Email"}
                        </AppleBadge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-neutral-500 tabular-nums">
                        <span>
                          Joined: <LocalTime date={u.created_at} format="short" />
                        </span>
                        {u.email_confirmed_at ? (
                          <span>
                            Email Confirmed:{" "}
                            <LocalTime date={u.email_confirmed_at} format="short" />
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            Awaiting email confirmation link
                          </span>
                        )}
                        {(u.access_starts_at || u.access_expires_at) && (
                          <span className="text-neutral-700 font-medium">
                            Window:{" "}
                            {u.access_starts_at ? (
                              <LocalTime date={u.access_starts_at} format="short" />
                            ) : (
                              "Immediate"
                            )}{" "}
                            &rarr;{" "}
                            {u.access_expires_at ? (
                              <LocalTime date={u.access_expires_at} format="short" />
                            ) : (
                              "No Expiry"
                            )}
                          </span>
                        )}
                        {u.restriction_reason && (
                          <span className="text-rose-700">Note: {u.restriction_reason}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {u.email_confirmed_at &&
                        u.approval_status !== "approved" && (
                          <AppleButton
                            type="button"
                            size="sm"
                            disabled={isPending}
                            onClick={() => handleQuickApprove(u)}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </AppleButton>
                        )}

                      {u.email_confirmed_at && !isProtectedSuperAdmin && (
                        <AppleButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isPending}
                          onClick={() => openWindowModal(u)}
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          <span>Access Dates</span>
                        </AppleButton>
                      )}

                      {!isProtectedSuperAdmin &&
                        u.id !== currentAdminId &&
                        u.email_confirmed_at &&
                        u.approval_status === "approved" && (
                          <AppleButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isPending}
                            onClick={() =>
                              handleToggleAdminRole(
                                u,
                                u.role === "admin" ? "user" : "admin"
                              )
                            }
                          >
                            <ShieldAlert className="w-3.5 h-3.5 text-neutral-700" />
                            <span>
                              {u.role === "admin" ? "Demote Admin" : "Make Admin"}
                            </span>
                          </AppleButton>
                        )}

                      {!isProtectedSuperAdmin &&
                        u.approval_status !== "suspended" && (
                          <AppleButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isPending}
                            onClick={() => {
                              setDecisionModal({
                                user: u,
                                action:
                                  u.approval_status === "pending"
                                    ? "reject"
                                    : "suspend",
                              });
                              setDecisionReason("");
                            }}
                          >
                            <Ban className="w-3.5 h-3.5 text-rose-600" />
                            <span>
                              {u.approval_status === "pending" ? "Decline" : "Suspend"}
                            </span>
                          </AppleButton>
                        )}
                    </div>
                  </div>
                );
              })}
              </div>
              <PaginationBar
                page={safeUserPage}
                pageSize={adminPageSize}
                totalCount={filteredUsers.length}
                onPageChange={setUserPage}
                onPageSizeChange={handleAdminPageSizeChange}
                pageSizeOptions={[10, 20, 50, 100]}
                itemLabel="users"
              />
            </>
          )}
        </AppleCard>
      )}

      {/* TAB 2: INSTAGRAM TESTER QUEUE */}
      {mainTab === "instagram" && (
        <AppleCard variant="canvas" className="overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "pending_admin", label: "Needs Invite" },
                  { id: "invite_sent", label: "Invite Sent" },
                  { id: "connected", label: "Connected" },
                  { id: "rejected", label: "Declined" },
                  { id: "all", label: "All Requests" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setIgFilter(f.id);
                    setIgPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                    igFilter === f.id
                      ? "bg-neutral-900 text-white"
                      : "bg-white border border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <a
              href={metaAppRolesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex"
            >
              <AppleButton type="button" size="sm" variant="secondary">
                <span>Open Meta App Roles</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </AppleButton>
            </a>
          </div>

          {filteredIgRequests.length === 0 ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              No Instagram tester requests match this filter.
            </div>
          ) : (
            <>
              <div className="divide-y divide-neutral-200">
                {paginatedIgRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={buildSafeInstagramProfileUrl(req.instagram_username)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[13.5px] font-semibold text-neutral-900 hover:underline inline-flex items-center gap-1"
                      >
                        <span>@{req.instagram_username}</span>
                        <ExternalLink className="w-3 h-3 text-neutral-400" />
                      </a>

                      {req.status === "pending_admin" && (
                        <AppleBadge variant="warning" size="sm">
                          Needs Meta Tester Invite
                        </AppleBadge>
                      )}
                      {req.status === "invite_sent" && (
                        <AppleBadge variant="success" size="sm">
                          Invite Sent • Waiting User Accept
                        </AppleBadge>
                      )}
                      {req.status === "connected" && (
                        <AppleBadge variant="success" size="sm">
                          Connected via OAuth
                        </AppleBadge>
                      )}
                      {req.status === "rejected" && (
                        <AppleBadge variant="error" size="sm">
                          Declined
                        </AppleBadge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-neutral-500 tabular-nums">
                      <span>
                        User: <strong className="text-neutral-700">{req.user_email}</strong>
                      </span>
                      <span>
                        Submitted: <LocalTime date={req.created_at} format="short" />
                      </span>
                      {req.invited_at && (
                        <span>
                          Invited: <LocalTime date={req.invited_at} format="short" />
                        </span>
                      )}
                      {req.connected_at && (
                        <span>
                          Connected: <LocalTime date={req.connected_at} format="short" />
                        </span>
                      )}
                      {req.admin_note && (
                        <span className="text-rose-700">Note: {req.admin_note}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <AppleButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => handleCopyHandle(req.instagram_username)}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Handle</span>
                    </AppleButton>

                    {req.status === "pending_admin" && (
                      <AppleButton
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleMarkIgInviteSent(req)}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Mark Invite Sent</span>
                      </AppleButton>
                    )}

                    {(req.status === "pending_admin" || req.status === "invite_sent") && (
                      <AppleButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isPending}
                        onClick={() => {
                          setIgRejectModal(req);
                          setIgRejectNote("");
                        }}
                      >
                        <X className="w-3.5 h-3.5 text-rose-600" />
                        <span>Decline</span>
                      </AppleButton>
                    )}
                  </div>
                </div>
              ))}
              </div>
              <PaginationBar
                page={safeIgPage}
                pageSize={adminPageSize}
                totalCount={filteredIgRequests.length}
                onPageChange={setIgPage}
                onPageSizeChange={handleAdminPageSizeChange}
                pageSizeOptions={[10, 20, 50, 100]}
                itemLabel="requests"
              />
            </>
          )}
        </AppleCard>
      )}

      {/* TAB 2B: FB TESTER QUEUE */}
      {mainTab === "facebook" && (
        <AppleCard variant="canvas" className="overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "pending_admin", label: "Needs Invite" },
                  { id: "invite_sent", label: "Invite Sent" },
                  { id: "connected", label: "Connected" },
                  { id: "rejected", label: "Declined" },
                  { id: "all", label: "All Requests" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFbFilter(f.id);
                    setFbPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                    fbFilter === f.id
                      ? "bg-neutral-900 text-white"
                      : "bg-white border border-neutral-200 text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <a
              href={metaAppRolesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex"
            >
              <AppleButton type="button" size="sm" variant="secondary">
                <span>Open Meta App Roles</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </AppleButton>
            </a>
          </div>

          {filteredFbRequests.length === 0 ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              No Facebook tester requests match this filter.
            </div>
          ) : (
            <>
              <div className="divide-y divide-neutral-200">
                {paginatedFbRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={buildSafeFacebookProfileUrl(req.facebook_profile_id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[13.5px] font-semibold text-neutral-900 hover:underline inline-flex items-center gap-1"
                        >
                          <span>{formatFacebookProfileDisplay(req.facebook_profile_id)}</span>
                          <ExternalLink className="w-3 h-3 text-neutral-400" />
                        </a>

                        {req.status === "pending_admin" && (
                          <AppleBadge variant="warning" size="sm">
                            Needs Meta Tester Invite
                          </AppleBadge>
                        )}
                        {req.status === "invite_sent" && (
                          <AppleBadge variant="success" size="sm">
                            Invite Sent • Waiting User Accept
                          </AppleBadge>
                        )}
                        {req.status === "connected" && (
                          <AppleBadge variant="success" size="sm">
                            Connected
                          </AppleBadge>
                        )}
                        {req.status === "rejected" && (
                          <AppleBadge variant="error" size="sm">
                            Declined
                          </AppleBadge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-neutral-500 tabular-nums">
                        <span>
                          User: <strong className="text-neutral-700">{req.user_email}</strong>
                        </span>
                        <span>
                          Submitted: <LocalTime date={req.created_at} format="short" />
                        </span>
                        {req.invited_at && (
                          <span>
                            Invited: <LocalTime date={req.invited_at} format="short" />
                          </span>
                        )}
                        {req.connected_at && (
                          <span>
                            Connected: <LocalTime date={req.connected_at} format="short" />
                          </span>
                        )}
                        {req.admin_note && (
                          <span className="text-rose-700">Note: {req.admin_note}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <AppleButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => handleCopyHandle(req.facebook_profile_id)}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy ID</span>
                      </AppleButton>

                      {req.status === "pending_admin" && (
                        <AppleButton
                          type="button"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleMarkFbStatus(req, "invite_sent")}
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Mark Invite Sent</span>
                        </AppleButton>
                      )}

                      {req.status === "invite_sent" && (
                        <AppleButton
                          type="button"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleMarkFbStatus(req, "connected")}
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark Connected</span>
                        </AppleButton>
                      )}

                      {(req.status === "pending_admin" || req.status === "invite_sent") && (
                        <AppleButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isPending}
                          onClick={() => {
                            setFbRejectModal(req);
                            setFbRejectNote("");
                          }}
                        >
                          <X className="w-3.5 h-3.5 text-rose-600" />
                          <span>Decline</span>
                        </AppleButton>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <PaginationBar
                page={safeFbPage}
                pageSize={adminPageSize}
                totalCount={filteredFbRequests.length}
                onPageChange={setFbPage}
                onPageSizeChange={handleAdminPageSizeChange}
                pageSizeOptions={[10, 20, 50, 100]}
                itemLabel="requests"
              />
            </>
          )}
        </AppleCard>
      )}

      {/* TAB 3: ERRORS & REPORTS */}
      {mainTab === "reports" && (
        <AdminReportsTab
          errorReports={errorReports}
          failedTasks={failedTasks}
          search={search}
          pageSize={adminPageSize}
          onPageSizeChange={handleAdminPageSizeChange}
          onRefresh={refreshData}
        />
      )}

      {/* TAB 4: AUDIT LOG */}
      {mainTab === "audit" && (
        <AppleCard variant="canvas" className="overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              No administrative actions recorded yet.
            </div>
          ) : (
            <>
              <div className="divide-y divide-neutral-200">
                {paginatedAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <AppleBadge variant="neutral" size="sm">
                        {log.action}
                      </AppleBadge>
                      <span className="font-medium text-neutral-900">
                        {log.admin_email || "System"}
                      </span>
                      {log.target_email && (
                        <span className="text-neutral-500">
                          &rarr; {log.target_email}
                        </span>
                      )}
                    </div>
                    {Object.keys(log.details || {}).length > 0 && (
                      <p className="text-[11px] font-mono text-neutral-500 truncate">
                        {JSON.stringify(log.details)}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                    <LocalTime date={log.created_at} />
                  </span>
                </div>
              ))}
              </div>
              <PaginationBar
                page={safeAuditPage}
                pageSize={adminPageSize}
                totalCount={auditLogs.length}
                onPageChange={setAuditPage}
                onPageSizeChange={handleAdminPageSizeChange}
                pageSizeOptions={[10, 20, 50, 100]}
                itemLabel="audit events"
              />
            </>
          )}
        </AppleCard>
      )}

      {/* MODAL: SET ACCESS DATES */}
      {windowModalUser && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
          onClick={() => setWindowModalUser(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-semibold text-neutral-900">
                  Manage Access Date Window
                </h3>
                <p className="text-[11.5px] text-neutral-500 truncate">
                  {windowModalUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWindowModalUser(null)}
                aria-label="Close modal"
                className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWindow} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-neutral-100 rounded-[6px] border border-neutral-200">
                {(
                  [
                    { id: "unlimited", label: "Unlimited" },
                    { id: "until_date", label: "Fixed Expiry" },
                    { id: "custom_range", label: "Date Range" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setWindowMode(m.id)}
                    className={`py-1.5 rounded-[4px] font-medium cursor-pointer transition-colors ${
                      windowMode === m.id
                        ? "bg-white text-neutral-900 shadow-apple-soft"
                        : "text-neutral-600 hover:text-neutral-900"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {windowMode === "custom_range" && (
                <div className="space-y-1.5">
                  <label className="block font-medium text-neutral-700">
                    Access Starts At (Local Time)
                  </label>
                  <AppleInput
                    type="datetime-local"
                    value={startsAtInput}
                    onChange={(e) => setStartsAtInput(e.target.value)}
                    required
                  />
                </div>
              )}

              {windowMode !== "unlimited" && (
                <div className="space-y-1.5">
                  <label className="block font-medium text-neutral-700">
                    Access Expires At (Local Time)
                  </label>
                  <AppleInput
                    type="datetime-local"
                    value={expiresAtInput}
                    onChange={(e) => setExpiresAtInput(e.target.value)}
                    required
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block font-medium text-neutral-700">
                  Admin Note / Reason (Optional)
                </label>
                <AppleInput
                  type="text"
                  value={windowReason}
                  onChange={(e) => setWindowReason(e.target.value)}
                  placeholder="e.g. 30-day creator trial"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setWindowModalUser(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton type="submit" size="sm" isLoading={isPending}>
                  Save Access Window
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SUSPEND / DECLINE USER */}
      {decisionModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
          onClick={() => setDecisionModal(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-[14.5px] font-semibold text-neutral-900">
                {decisionModal.action === "suspend"
                  ? "Suspend User Access"
                  : "Decline Signup Request"}
              </h3>
              <button
                type="button"
                onClick={() => setDecisionModal(null)}
                aria-label="Close modal"
                className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmDecision} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <p className="text-neutral-600">
                Target account: <strong>{decisionModal.user.email}</strong>. Their workspace routes, APIs, RLS queries, and scheduled Instagram cron jobs will be blocked immediately.
              </p>
              <div className="space-y-1.5">
                <label className="block font-medium text-neutral-700">
                  Reason shown to user (Optional)
                </label>
                <AppleInput
                  type="text"
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                  placeholder="Optional reason..."
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDecisionModal(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton
                  type="submit"
                  size="sm"
                  variant="danger"
                  isLoading={isPending}
                >
                  Confirm {decisionModal.action === "suspend" ? "Suspend" : "Decline"}
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DECLINE IG REQUEST */}
      {igRejectModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
          onClick={() => setIgRejectModal(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-[14.5px] font-semibold text-neutral-900">
                Decline Instagram Tester Request
              </h3>
              <button
                type="button"
                onClick={() => setIgRejectModal(null)}
                aria-label="Close modal"
                className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmIgReject} className="p-5 space-y-4 text-xs">
              <p className="text-neutral-600">
                Handle: <strong>@{igRejectModal.instagram_username}</strong> (submitted by{" "}
                {igRejectModal.user_email})
              </p>
              <div className="space-y-1.5">
                <label className="block font-medium text-neutral-700">
                  Note for User (e.g. account must be Professional / typo in handle)
                </label>
                <AppleInput
                  type="text"
                  maxLength={300}
                  value={igRejectNote}
                  onChange={(e) => setIgRejectNote(e.target.value)}
                  placeholder="Account not found or still personal..."
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIgRejectModal(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton
                  type="submit"
                  size="sm"
                  variant="danger"
                  isLoading={isPending}
                >
                  Decline Request
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DECLINE FB TESTER REQUEST */}
      {fbRejectModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-neutral-950/45"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fb-decline-modal-title"
          onClick={() => {
            if (!isPending) setFbRejectModal(null);
          }}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
              <h3
                id="fb-decline-modal-title"
                className="text-[14.5px] font-semibold text-neutral-900"
              >
                Decline Facebook Tester Request
              </h3>
              <button
                type="button"
                disabled={isPending}
                onClick={() => setFbRejectModal(null)}
                aria-label="Close modal"
                className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmFbReject} className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <p className="text-neutral-600">
                Profile:{" "}
                <strong>{formatFacebookProfileDisplay(fbRejectModal.facebook_profile_id)}</strong>{" "}
                (submitted by {fbRejectModal.user_email})
              </p>
              <div className="space-y-1.5">
                <label className="block font-medium text-neutral-700">
                  Note for User (e.g. invalid ID / profile not found / Page access required)
                </label>
                <AppleInput
                  type="text"
                  maxLength={300}
                  value={fbRejectNote}
                  onChange={(e) => setFbRejectNote(e.target.value)}
                  placeholder="Profile ID not found on Facebook..."
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <AppleButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setFbRejectModal(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton
                  type="submit"
                  size="sm"
                  variant="danger"
                  isLoading={isPending}
                >
                  Decline Request
                </AppleButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
