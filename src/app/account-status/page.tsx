import Link from "next/link";
import { redirect } from "next/navigation";
import { Clock, ShieldAlert, CalendarClock, MailCheck, LogOut, Ban, ShieldCheck } from "lucide-react";
import { confirmDpdpConsentAction, signOut } from "@/app/actions/auth";
import { getUserAccessState } from "@/lib/security/access-control";
import { createClient } from "@/lib/supabase/server";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { LocalTime } from "@/components/ui/local-time";
import { DangerZoneCard } from "@/components/settings/danger-zone-card";

export const dynamic = "force-dynamic";

const STATUS_META = {
  unverified_email: {
    badge: "Email Confirmation Required",
    variant: "warning" as const,
    title: "Confirm Your Email Address",
    description:
      "Check your inbox and click the Supabase confirmation link sent when you signed up. Once confirmed, your account will be queued for administrator approval.",
    icon: MailCheck,
  },
  pending_approval: {
    badge: "Pending Approval",
    variant: "warning" as const,
    title: "Your Account Is Awaiting Admin Approval",
    description:
      "Your email is verified and your account is in the review queue. Once an administrator approves access, you will be able to open the Social-Hub workspace.",
    icon: Clock,
  },
  not_yet_active: {
    badge: "Scheduled Access",
    variant: "neutral" as const,
    title: "Access Window Has Not Started Yet",
    description:
      "Your account is approved for a scheduled access window that starts in the future.",
    icon: CalendarClock,
  },
  expired: {
    badge: "Access Expired",
    variant: "error" as const,
    title: "Your Scheduled Access Window Has Ended",
    description:
      "Your time-limited workspace access window has expired. Contact an administrator if you need your dates extended.",
    icon: CalendarClock,
  },
  suspended: {
    badge: "Suspended",
    variant: "error" as const,
    title: "Account Access Suspended",
    description:
      "Your access to Social-Hub has been paused by an administrator.",
    icon: ShieldAlert,
  },
  rejected: {
    badge: "Access Declined",
    variant: "error" as const,
    title: "Access Request Declined",
    description:
      "Your registration was not approved for access to this workspace.",
    icon: Ban,
  },
  missing_profile: {
    badge: "Setup Pending",
    variant: "warning" as const,
    title: "Profile Initialization Pending",
    description:
      "Your user profile is still syncing. Sign out and try again shortly, or contact an administrator.",
    icon: Clock,
  },
};

export default async function AccountStatusPage() {
  const { user, accessState } = await getUserAccessState();

  if (!user || !accessState) {
    redirect("/login?redirectTo=/account-status");
  }

  if (accessState.allowed) {
    redirect("/dashboard");
  }

  const meta =
    STATUS_META[
      accessState.reason === "allowed" ? "pending_approval" : accessState.reason
    ];
  const Icon = meta.icon;

  // Check whether DPDP 18+ consent needs explicit capture (e.g., direct OAuth signup)
  let needsDpdpConsent = false;
  try {
    const supabase = await createClient();
    const { data: consentRow } = await supabase
      .from("profiles")
      .select("dpdp_consent_at")
      .eq("id", user.id)
      .single();
    needsDpdpConsent = Boolean(consentRow && !consentRow.dpdp_consent_at);
  } catch {
    needsDpdpConsent = false;
  }

  return (
    <main className="min-h-[calc(100vh-48px)] bg-[#fafafa] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-4">
        <AppleCard variant="canvas" className="p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[6px] border border-neutral-200 bg-neutral-50 flex items-center justify-center text-neutral-800 shrink-0">
                <Icon className="w-5 h-5" strokeWidth={1.65} />
              </div>
              <div className="space-y-1">
                <AppleBadge variant={meta.variant}>{meta.badge}</AppleBadge>
                <h1 className="text-[18px] font-semibold tracking-tight text-neutral-900">
                  {meta.title}
                </h1>
              </div>
            </div>
          </div>

          <p className="text-[13.5px] leading-relaxed text-neutral-600">
            {meta.description}
          </p>

          <div className="rounded-[6px] border border-neutral-200 bg-neutral-50 p-4 space-y-2.5 text-[12.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-neutral-500">Signed-in email</span>
              <span className="font-medium text-neutral-900 truncate max-w-full">
                {user.email}
              </span>
            </div>

            {accessState.accessStartsAt && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-neutral-500">Access starts</span>
                <span className="font-medium text-neutral-900 tabular-nums">
                  <LocalTime date={accessState.accessStartsAt} />
                </span>
              </div>
            )}

            {accessState.accessExpiresAt && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-neutral-500">Access ends</span>
                <span className="font-medium text-neutral-900 tabular-nums">
                  <LocalTime date={accessState.accessExpiresAt} />
                </span>
              </div>
            )}

            {accessState.restrictionReason && (
              <div className="pt-2 border-t border-neutral-200 space-y-1">
                <span className="text-neutral-500 block">Admin note</span>
                <p className="text-neutral-800 font-medium">
                  {accessState.restrictionReason}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[12px] text-neutral-500">
              Refresh this page after approval or window start.
            </span>
            <form action={signOut}>
              <AppleButton type="submit" variant="secondary" size="sm">
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </AppleButton>
            </form>
          </div>
        </AppleCard>

        {needsDpdpConsent && (
          <AppleCard variant="canvas" className="p-4 sm:p-5 space-y-3 border-amber-200 bg-amber-50/40">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 text-[12px] text-neutral-700 leading-relaxed">
                <p className="font-semibold text-neutral-900">
                  DPDP Act 2023 Consent Required (18+)
                </p>
                <p>
                  Confirm that you are 18+ and consent to Social-Hub processing your account and connected channel tokens under the{" "}
                  <Link href="/privacy" className="text-apple-blue underline">
                    Privacy Notice
                  </Link>{" "}
                  and{" "}
                  <Link href="/terms" className="text-apple-blue underline">
                    Terms of Service
                  </Link>
                  .
                </p>
              </div>
            </div>
            <form action={confirmDpdpConsentAction} className="flex justify-end">
              <AppleButton type="submit" size="sm">
                Confirm 18+ &amp; DPDP Consent
              </AppleButton>
            </form>
          </AppleCard>
        )}

        <DangerZoneCard email={user.email || ""} compact />
      </div>
    </main>
  );
}
