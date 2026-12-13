import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import { Cookie, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Cookie & Browser Storage Policy",
  description:
    "How Social-Hub uses essential authentication cookies, OAuth CSRF state cookies, localStorage presets, and PWA offline storage.",
};

export default function CookiesPage() {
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
            <div className="w-10 h-10 rounded-xl bg-neutral-100 text-neutral-800 flex items-center justify-center shrink-0">
              <Cookie className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">
                Cookie &amp; Browser Storage Policy
              </h1>
              <p className="text-xs text-apple-ink-muted">
                Last Updated: {LEGAL_ENTITY.lastUpdatedDisplay} &bull; Zero Third-Party Ad Trackers
              </p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-4 leading-relaxed">
            <p className="text-apple-ink-muted">
              Social-Hub uses strictly necessary cookies and local browser storage solely to authenticate sessions, prevent cross-site request forgery (CSRF), and store your workspace preferences. We do <strong>not</strong> run advertising pixels, cross-site behavioral tracking cookies, or data-broker scripts.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">
              1. Strictly Necessary Cookies
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
              <li>
                <strong>Supabase Auth Session Cookies (<code>sb-*-auth-token*</code>):</strong>{" "}
                Required to keep you authenticated across workspace routes and Server Actions. Automatically cleared when you sign out or delete your account.
              </li>
              <li>
                <strong>OAuth CSRF State Cookies (<code>youtube_oauth_state</code>, <code>fb_oauth_state</code>, <code>ig_oauth_state</code>, <code>meta_oauth_state</code>):</strong>{" "}
                Short-lived (10-minute), <code>HttpOnly</code>, <code>SameSite=Lax</code> HMAC-signed cookies bound to your user ID while connecting YouTube, Facebook, or Instagram. Deleted immediately after callback verification.
              </li>
              <li>
                <strong>Password Recovery &amp; Sign-Up Proof Cookies (<code>sh_pw_recovery</code>, <code>sh_dpdp_consent</code>):</strong>{" "}
                Short-lived (10-minute), <code>HttpOnly</code>, <code>SameSite=Lax</code> HMAC-signed cookies used to verify password reset completion (single-use) or OAuth 18+ DPDP consent confirmation. Cleared immediately on completion or sign-out.
              </li>
            </ul>

            <h2 className="text-lg font-semibold text-apple-ink">
              2. Local Browser Storage &amp; PWA Cache
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
              <li>
                <strong>Batch Metadata Presets (<code>social_hub_batch_presets_v1</code>):</strong>{" "}
                Stores reusable Batch Queue description templates, default tags, privacy, and category preferences locally on your device.
              </li>
              <li>
                <strong>Sidebar Layout Preference (<code>social_hub_sidebar_collapsed</code>):</strong>{" "}
                Stores your desktop navigation sidebar collapsed/expanded UI state locally on your device.
              </li>
              <li>
                <strong>PWA Install Prompt Preference (<code>social_hub_pwa_banner_dismissed</code>):</strong>{" "}
                Remembers whether you dismissed the install banner.
              </li>
              <li>
                <strong>Service Worker Shell Cache (<code>social-hub-shell-v2</code>):</strong>{" "}
                Caches only public icons, the brand logo, and the offline fallback page (plus hashed static build assets in production). Authenticated HTML pages, API responses, and OAuth tokens are never cached by the Service Worker.
              </li>
            </ul>

            <h2 className="text-lg font-semibold text-apple-ink">
              3. Managing Browser Storage
            </h2>
            <p className="text-apple-ink-muted">
              You can clear cookies or site data anytime in your browser settings. Note that disabling strictly necessary authentication cookies will prevent signing in to Social-Hub. For privacy enquiries, contact{" "}
              <a
                href={`mailto:${LEGAL_ENTITY.contactEmail}`}
                className="text-apple-blue underline font-mono"
              >
                {LEGAL_ENTITY.contactEmail}
              </a>
              .
            </p>

            <div className="pt-4 border-t border-apple-hairline flex flex-wrap gap-4 text-xs text-apple-ink-muted">
              <Link href="/privacy" className="text-apple-blue underline">
                Privacy Policy
              </Link>
              <Link href="/terms" className="text-apple-blue underline">
                Terms of Service
              </Link>
              <Link href="/grievance" className="text-apple-blue underline">
                Grievance Officer
              </Link>
              <Link href="/data-deletion" className="text-apple-blue underline">
                Data Deletion
              </Link>
            </div>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
