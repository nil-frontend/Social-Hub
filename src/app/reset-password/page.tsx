import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AlertTriangle, Mail } from "lucide-react";
import { getCurrentUser } from "@/app/actions/auth";
import { getUserAccessState } from "@/lib/security/access-control";
import {
  PASSWORD_RECOVERY_COOKIE_NAME,
  verifyPasswordRecoveryProof,
} from "@/lib/security/oauth-state";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { BrandIcon } from "@/components/ui/brand-logo";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const user = await getCurrentUser();
  const cookieStore = await cookies();
  const recoveryCookie = cookieStore.get(PASSWORD_RECOVERY_COOKIE_NAME)?.value;

  const hasValidRecoveryProof = Boolean(
    user?.id && verifyPasswordRecoveryProof(recoveryCookie, user.id)
  );

  if (user && hasValidRecoveryProof) {
    const { accessState } = await getUserAccessState({ user });
    if (accessState?.reason === "suspended" || accessState?.reason === "rejected") {
      redirect("/account-status");
    }

    return (
      <div className="min-h-[calc(100vh-44px)] flex flex-col justify-center items-center px-4 py-12">
        <ResetPasswordForm userEmail={user.email || ""} />
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-44px)] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center flex flex-col items-center">
          <BrandIcon size={56} className="mb-4 shadow-sm" />
          <h1 className="text-2xl font-semibold tracking-tight text-apple-ink">
            Reset Link Expired or Missing
          </h1>
          <p className="mt-2 text-[14px] text-apple-ink-muted">
            Password reset sessions expire after 10 minutes or a single use and require opening a valid email reset link.
          </p>
        </div>

        <AppleCard variant="canvas" className="p-6 shadow-apple-soft space-y-4">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/70 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <p className="leading-relaxed">
              Request a fresh password reset link and open it in the same browser you requested it from. If you are already signed in and remember your current password, you can change it directly in Settings.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <Link href="/login?mode=forgot" className="flex-1">
              <AppleButton type="button" className="w-full" size="md">
                <Mail className="w-4 h-4 mr-1.5" />
                <span>Request Reset Link</span>
              </AppleButton>
            </Link>
            <Link href={user ? "/settings" : "/login"} className="flex-1">
              <AppleButton type="button" variant="secondary" className="w-full" size="md">
                <span>{user ? "Go to Settings" : "Back to Sign In"}</span>
              </AppleButton>
            </Link>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
