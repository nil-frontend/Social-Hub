import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import { Trash2, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Data Deletion Instructions",
  description:
    "User Data Deletion Instructions for Social-Hub under India DPDP Act 2023, Meta Platform Rules, and Google API Policies.",
};

export default function DataDeletionPage() {
  return (
    <div className="min-h-screen bg-apple-pearl py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <Link href="/">
          <AppleButton size="sm" variant="secondary" className="gap-2">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Social-Hub</span>
          </AppleButton>
        </Link>

        <AppleCard variant="canvas" className="p-8 sm:p-10 shadow-apple-soft space-y-6">
          <div className="flex items-center gap-3 border-b border-apple-hairline pb-4">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">
                Data Deletion Instructions
              </h1>
              <p className="text-xs text-apple-ink-muted">
                DPDP Act 2023 (Section 12(3) Erasure), Meta &amp; Google Account Data Removal
              </p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-4 leading-relaxed">
            <p className="text-apple-ink-muted">
              Under Section 12(3) of India&apos;s Digital Personal Data Protection Act, 2023, Meta Platform Rules, and Google API Services Policies, you have the right to withdraw consent and request permanent erasure of your personal data and connected social tokens at any time.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">
              How to Erase Your Data Immediately
            </h2>
            <ol className="list-decimal pl-5 space-y-2.5 text-apple-ink-muted">
              <li>
                <strong>Complete Self-Serve Account Deletion (Instant):</strong> Sign in to Social-Hub, open{" "}
                <Link href="/settings" className="text-apple-blue underline">
                  Settings
                </Link>{" "}
                (or the{" "}
                <Link href="/account-status" className="text-apple-blue underline">
                  Account Status
                </Link>{" "}
                page if your account is unverified, pending approval, expired, suspended, or declined), scroll to the red <strong>Danger Zone</strong> section, click <strong>Delete Account</strong>, and type your account email to confirm. This permanently deletes your authentication account, profile, encrypted Gemini API key, all connected social tokens, drafts, tasks, scheduled Storage videos, and email-keyed rate-limit entries while anonymizing audit-log details immediately.
              </li>
              <li>
                <strong>Disconnect Individual Channels (Instant):</strong> Open{" "}
                <Link href="/channels" className="text-apple-blue underline">
                  Channels
                </Link>{" "}
                and click <em>Disconnect</em> on any YouTube, Facebook Page, or Instagram account to immediately delete its encrypted access and refresh tokens.
              </li>
              <li>
                <strong>Revoke Third-Party App Access Externally:</strong>
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li>
                    <strong>Facebook / Instagram:</strong> Open Facebook &rarr; <em>Settings &amp; Privacy &rarr; Settings &rarr; Apps and Websites</em>, locate <strong>Social-Hub</strong>, and click <strong>Remove</strong>.
                  </li>
                  <li>
                    <strong>Google / YouTube:</strong> Visit{" "}
                    <a
                      href="https://myaccount.google.com/permissions"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-apple-blue underline"
                    >
                      Google Account Third-Party Connections
                    </a>{" "}
                    and revoke <strong>Social-Hub</strong>.
                  </li>
                </ul>
              </li>
              <li>
                <strong>Manual Erasure Request (Grievance Officer):</strong> Email{" "}
                <a
                  href={`mailto:${LEGAL_ENTITY.contactEmail}?subject=Data%20Deletion%20Request`}
                  className="text-apple-blue underline font-mono"
                >
                  {LEGAL_ENTITY.contactEmail}
                </a>{" "}
                with the subject <em>&ldquo;Data Deletion Request&rdquo;</em> specifying your registered email address. Your request will be acknowledged within 24 hours and confirmed erased promptly. See our{" "}
                <Link href="/grievance" className="text-apple-blue underline">
                  Grievance Redressal page
                </Link>{" "}
                for full details.
              </li>
            </ol>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
