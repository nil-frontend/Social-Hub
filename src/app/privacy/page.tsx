import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { ShieldCheck, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | Social-Hub",
  description: "Privacy Policy for Social-Hub multi-platform content distribution.",
};

export default function PrivacyPolicyPage() {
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
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">Privacy Policy</h1>
              <p className="text-xs text-apple-ink-muted">Last Updated: November 30, 2026</p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-4 leading-relaxed">
            <h2 className="text-lg font-semibold text-apple-ink">1. Information We Collect</h2>
            <p className="text-apple-ink-muted">
              Social-Hub connects to third-party services (such as YouTube, Facebook, and Instagram) via OAuth 2.0 authorization granted explicitly by you. We only collect the necessary identifiers (Channel IDs, Page IDs, Instagram handles) and temporary authorization tokens required to schedule and publish video content on your behalf.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">2. How Your Data is Protected</h2>
            <p className="text-apple-ink-muted">
              All access tokens and refresh tokens are encrypted at rest using industry-standard AES-256-GCM encryption before being stored in our secure database. Tokens are decrypted only in memory when dispatching scheduled video uploads.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">3. Data Sharing & Third Parties</h2>
            <p className="text-apple-ink-muted">
              We never sell, rent, or share your account credentials or personal information with any third party. Your data is used exclusively to facilitate video uploads to the specific accounts you authorize.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">4. Data Deletion</h2>
            <p className="text-apple-ink-muted">
              You can disconnect any social media account at any time directly from the Channels dashboard in Social-Hub. Disconnecting immediately deletes the associated authentication tokens from our database. To request complete account deletion, visit our <Link href="/data-deletion" className="text-apple-blue underline">Data Deletion Instructions</Link>.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">5. Contact</h2>
            <p className="text-apple-ink-muted">
              If you have any questions regarding this Privacy Policy, please contact us at nilkanthadwibedi@gmail.com.
            </p>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
