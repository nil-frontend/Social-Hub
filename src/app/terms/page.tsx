import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { FileText, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Terms of Service | Social-Hub",
  description: "Terms of Service for Social-Hub.",
};

export default function TermsPage() {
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
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">Terms of Service</h1>
              <p className="text-xs text-apple-ink-muted">Last Updated: November 30, 2026</p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-4 leading-relaxed">
            <h2 className="text-lg font-semibold text-apple-ink">1. Acceptance of Terms</h2>
            <p className="text-apple-ink-muted">
              By using Social-Hub, you agree to comply with and be bound by these Terms of Service as well as the terms and policies of YouTube, Facebook, and Instagram.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">2. Permitted Use</h2>
            <p className="text-apple-ink-muted">
              Social-Hub is designed for creators to manage, schedule, and distribute video content across authorized social media accounts. You are solely responsible for ensuring all published media complies with copyright laws and platform community standards.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">3. Limitation of Liability</h2>
            <p className="text-apple-ink-muted">
              Social-Hub is provided &quot;as is&quot; without warranties of any kind. We are not responsible for any platform rate limits, API deprecations, or content strikes imposed by third-party platforms.
            </p>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
