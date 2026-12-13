"use client";

import React, { useState, useActionState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleInput } from "@/components/ui/apple/input";
import { signIn, signUp, signInWithGoogle, requestPasswordReset } from "@/app/actions/auth";
import { BrandIcon } from "@/components/ui/brand-logo";
import { safeDecodeURIComponent } from "@/lib/storage/hosted-url";
import { Lock, Mail, User, CheckCircle2, AlertCircle, Loader2, ArrowLeft } from "lucide-react";

function GoogleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...props}>
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      />
    </svg>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirectTo") || "/dashboard";
  const urlError = searchParams.get("error");
  const modeParam = searchParams.get("mode");
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(
    modeParam === "forgot" ? "forgot" : modeParam === "signup" ? "signup" : "signin"
  );
  const [email, setEmail] = useState("");
  const [dpdpConsent, setDpdpConsent] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const [state, formAction, isPending] = useActionState(
    mode === "signup" ? signUp : signIn,
    { error: null, success: null }
  );
  const [forgotState, forgotAction, isForgotPending] = useActionState(
    requestPasswordReset,
    { error: null, success: null }
  );

  const handleGoogleSignIn = async () => {
    if (mode === "signup" && !dpdpConsent) {
      setGoogleError(
        "Please confirm you are 18+ and consent to the DPDP Privacy Notice & Terms below before signing up with Google."
      );
      return;
    }

    try {
      setGoogleLoading(true);
      setGoogleError(null);
      const res = await signInWithGoogle(redirectTo, {
        dpdpConsent: mode === "signup" ? dpdpConsent : false,
        mode: mode === "signup" ? "signup" : "signin",
      });
      if (res?.error) {
        setGoogleError(res.error);
        setGoogleLoading(false);
      }
    } catch (err: any) {
      // Next.js redirect() throws a special NEXT_REDIRECT digest
      if (typeof err?.digest === "string" && err.digest.startsWith("NEXT_REDIRECT")) {
        throw err;
      }
      setGoogleError(err?.message || "Failed to initiate Google sign in.");
      setGoogleLoading(false);
    }
  };

  const decodedUrlError = urlError
    ? urlError === "auth_code_exchange_failed"
      ? "Authentication session exchange failed. Please try again."
      : safeDecodeURIComponent(urlError)
    : null;

  const displayError =
    mode === "forgot"
      ? forgotState?.error || (forgotState?.success ? null : decodedUrlError)
      : state?.error || googleError || decodedUrlError;

  return (
    <div className="w-full max-w-md">
      {/* Brand Icon & Heading */}
      <div className="text-center mb-8 flex flex-col items-center">
        <BrandIcon size={56} className="mb-4 shadow-sm" />
        <h1 className="text-3xl font-semibold tracking-tight text-apple-ink">
          {mode === "signin"
            ? "Sign in to Social-Hub"
            : mode === "signup"
              ? "Create your Account"
              : "Reset your Password"}
        </h1>
        <p className="mt-2 text-[15px] text-apple-ink-muted">
          {mode === "signin"
            ? "Manage and distribute videos to all your channels"
            : mode === "signup"
              ? "Get started with multi-channel publishing in seconds"
              : "Enter your account email and we will send a reset link"}
        </p>
      </div>

      {/* Minimalist Segmented Tab Toggle (Sign In / Create Account) */}
      {mode !== "forgot" && (
        <div className="flex bg-neutral-100 p-1 rounded-[6px] border border-neutral-200 mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setGoogleError(null);
            }}
            className={`flex-1 py-1.5 text-[13px] font-medium rounded-[4px] transition-colors cursor-pointer ${
              mode === "signin"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setGoogleError(null);
            }}
            className={`flex-1 py-1.5 text-[13px] font-medium rounded-[4px] transition-colors cursor-pointer ${
              mode === "signup"
                ? "bg-white text-neutral-900 shadow-apple-soft"
                : "text-neutral-500 hover:text-neutral-900"
            }`}
          >
            Create Account
          </button>
        </div>
      )}

      {/* Auth Form Card */}
      <AppleCard variant="canvas" className="p-6 shadow-apple-soft">
        {mode === "forgot" ? (
          <form action={forgotAction} className="space-y-4">
            {displayError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200/60 text-xs text-rose-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p>{displayError}</p>
              </div>
            )}

            {forgotState?.success && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/60 text-xs text-emerald-700 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <p className="leading-relaxed">{forgotState.success}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                <span>Account email</span>
              </label>
              <AppleInput
                type="email"
                name="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="creator@example.com"
                autoComplete="email"
              />
            </div>

            <div className="pt-1 space-y-2.5">
              <AppleButton
                type="submit"
                className="w-full"
                size="lg"
                isLoading={isForgotPending}
              >
                Send Reset Link
              </AppleButton>

              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setGoogleError(null);
                }}
                className="w-full py-2 text-xs font-medium text-apple-ink-muted hover:text-apple-ink inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
            </div>
          </form>
        ) : (
        <div className="space-y-4">
          {/* Google Sign In Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={googleLoading || isPending}
            className="w-full h-10 px-4 rounded-[4px] bg-white hover:bg-neutral-50 border border-neutral-200 hover:border-neutral-300 text-neutral-900 flex items-center justify-center gap-2.5 text-[13.5px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-apple-blue" />
            ) : (
              <GoogleIcon className="shrink-0" />
            )}
            <span>
              {mode === "signin"
                ? "Continue with Google"
                : "Sign up with Google"}
            </span>
          </button>

          {/* Apple Divider */}
          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-apple-hairline" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-apple-canvas px-3 text-apple-ink-muted">
                or continue with email
              </span>
            </div>
          </div>

          <form action={formAction} className="space-y-4">
            <input type="hidden" name="redirectTo" value={redirectTo} />

            {/* Error Message Alert */}
            {displayError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200/60 text-xs text-rose-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p>{displayError}</p>
              </div>
            )}

            {/* Success Message Alert */}
            {state?.success && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/60 text-xs text-emerald-700 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <p>{state.success}</p>
              </div>
            )}

            {/* Full Name Field (Sign Up Only) */}
            {mode === "signup" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" />
                  <span>Full Name</span>
                </label>
                <AppleInput
                  type="text"
                  name="fullName"
                  placeholder="Your Name"
                  autoComplete="name"
                />
              </div>
            )}

            {/* Email Field */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                <span>Email address</span>
              </label>
              <AppleInput
                type="email"
                name="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="creator@example.com"
                autoComplete="email"
              />
            </div>

            {/* Password Field */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-apple-ink-muted flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Password</span>
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setGoogleError(null);
                    }}
                    className="text-[11.5px] font-medium text-apple-blue hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <AppleInput
                type="password"
                name="password"
                required
                placeholder="••••••••"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
              />
            </div>

            {/* DPDP Act 2023 Explicit Consent Notice (Sign Up Only) */}
            {mode === "signup" && (
              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                <label className="flex items-start gap-2.5 text-[11.5px] text-neutral-700 leading-relaxed cursor-pointer">
                  <input
                    type="checkbox"
                    name="dpdpConsent"
                    checked={dpdpConsent}
                    onChange={(e) => {
                      setDpdpConsent(e.target.checked);
                      if (googleError) setGoogleError(null);
                    }}
                    required
                    className="mt-0.5 w-4 h-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 shrink-0 cursor-pointer"
                  />
                  <span>
                    I confirm I am 18+ and consent to {`Social-Hub`} processing my account details and authorized YouTube/Meta OAuth tokens for video publishing per the{" "}
                    <Link href="/privacy" className="text-apple-blue underline font-medium">
                      DPDP Privacy Notice
                    </Link>{" "}
                    and{" "}
                    <Link href="/terms" className="text-apple-blue underline font-medium">
                      Terms of Service
                    </Link>
                    . I can withdraw consent anytime via Settings or Account Status &rarr; Delete Account.
                  </span>
                </label>
              </div>
            )}

            <div className="pt-2">
              <AppleButton
                type="submit"
                className="w-full"
                size="lg"
                isLoading={isPending}
              >
                {mode === "signin" ? "Sign In with Email" : "Create Account with Email"}
              </AppleButton>
            </div>
          </form>
        </div>
        )}
      </AppleCard>

      {/* Legal Footer Links */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11.5px] text-apple-ink-muted">
        <Link href="/privacy" className="hover:text-apple-ink transition-colors">
          Privacy Notice
        </Link>
        <Link href="/terms" className="hover:text-apple-ink transition-colors">
          Terms of Service
        </Link>
        <Link href="/grievance" className="hover:text-apple-ink transition-colors">
          Grievance Officer
        </Link>
        <Link href="/data-deletion" className="hover:text-apple-ink transition-colors">
          Data Deletion
        </Link>
        <Link href="/cookies" className="hover:text-apple-ink transition-colors">
          Cookies
        </Link>
      </div>

      {/* Back Link */}
      <p className="mt-8 text-center text-xs text-apple-ink-muted">
        <Link href="/" className="hover:text-apple-blue transition-colors">
          &larr; Back to Home
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-[calc(100vh-44px)] flex flex-col justify-center items-center px-4 py-12">
      <Suspense
        fallback={
          <div className="w-full max-w-md p-8 text-center text-apple-ink-muted text-xs">
            Loading...
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}
