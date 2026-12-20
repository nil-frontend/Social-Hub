import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import { ShieldCheck, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Privacy Policy & DPDP Notice",
  description:
    "Privacy Policy and standalone Data Privacy Notice for Social-Hub under India's Digital Personal Data Protection Act, 2023 (DPDP Act) and IT Rules, 2011.",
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
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">
                Privacy Policy &amp; DPDP Privacy Notice
              </h1>
              <p className="text-xs text-apple-ink-muted">
                Last Updated: {LEGAL_ENTITY.lastUpdatedDisplay} &bull; Compliant with DPDP Act, 2023 &amp; IT Act, 2000 (India)
              </p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-5 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                1. Data Fiduciary Identity &amp; Scope
              </h2>
              <p className="text-apple-ink-muted">
                {LEGAL_ENTITY.appName} is operated from the {LEGAL_ENTITY.jurisdictionCountry} by{" "}
                <strong>{LEGAL_ENTITY.grievanceOfficerName}</strong> (the &ldquo;Data Fiduciary&rdquo;). This standalone Privacy Notice applies to all creators and workspace users registering on or using {LEGAL_ENTITY.appName}, and is issued pursuant to the{" "}
                <strong>Digital Personal Data Protection Act, 2023 (DPDP Act)</strong>, the{" "}
                <strong>Information Technology Act, 2000</strong>, and the Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                2. Itemized Personal Data Collected &amp; Specific Purpose
              </h2>
              <p className="text-apple-ink-muted">
                We follow strict data minimization and collect only the personal data strictly necessary for the specified purposes below:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
                <li>
                  <strong>Account Identity Data (Email, Display Name, Profile Avatar):</strong> Collected via Email/Password sign-up or Google Sign-In solely for authentication, email verification, workspace access approval, and security alerts.
                </li>
                <li>
                  <strong>Authorized Social Channel Data &amp; OAuth Tokens:</strong> When you explicitly authorize YouTube, Facebook Pages, or Instagram Professional accounts via OAuth 2.0, we store Channel/Page/IG identifiers, account names, avatar URLs, and OAuth access/refresh tokens strictly to inspect playlists, schedule/publish videos, sync calendar statuses, and display read-only analytics/insights you request (including YouTube Analytics watch time &amp; audience retention via <code>yt-analytics.readonly</code>, Facebook Page insights via <code>read_insights</code>, Instagram Reel/account insights via <code>instagram_manage_insights</code>, and up to 25 recent platform-native uploads when queried via Analytics/MCP).
                </li>
                <li>
                  <strong>Creator-Provided Gemini API Key (Optional BYOK):</strong> If you save a personal Google Gemini API key in Settings, it is used exclusively to generate or optimize video titles, descriptions, hooks, and tags when triggered by you.
                </li>
                <li>
                  <strong>Video Drafts, Metadata &amp; Scheduled Media:</strong> Titles, descriptions, tags, release schedules, and temporary MP4/MOV/WebM uploads (for scheduled Instagram Reels &le; 50 MB) stored solely to execute your queued releases.
                </li>
                <li>
                  <strong>Security &amp; Audit Logs:</strong> IP- and email-keyed authentication rate-limit counters (automatically purged after 24 hours or immediately on account deletion), approval/restriction timestamps, and admin audit events (anonymized on self-serve account deletion) used strictly to prevent abuse, brute-force logins, and unauthorized workspace access.
                </li>
                <li>
                  <strong>Feedback, Bug Reports &amp; Feature Requests (Optional):</strong> When you submit a report via <code>/feedback</code>, we store your title, notes, selected platform/channel label, and sanitized error diagnostics (tokens, secrets, cookies, and <code>Bearer</code> headers are stripped before storage) solely to troubleshoot errors and improve the platform.
                </li>
                <li>
                  <strong>Optional Third-Party AI / MCP Connections:</strong> If you explicitly create a scoped Personal Access Token in <strong>Settings &rarr; AI &amp; MCP Connections</strong> or authorize an external AI client via OAuth 2.1 PKCE (<code>/oauth/mcp-consent</code>), we store only a one-way SHA-256 hash of your token, display prefix, granted scopes, expiry timestamp, and redacted MCP audit events (never raw tokens, encrypted social OAuth credentials, or personal Gemini API keys).
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                3. Security Safeguards &amp; Breach Notification
              </h2>
              <p className="text-apple-ink-muted">
                All social OAuth access/refresh tokens and personal Gemini API keys are encrypted at rest with <strong>AES-256-GCM</strong> before storage, protected by PostgreSQL Row Level Security (RLS) and database column-level privilege restrictions, and transmitted strictly over HTTPS/TLS. Decryption occurs only in volatile server memory during authorized API calls. In the event of a personal data breach, we will notify affected Data Principals and the{" "}
                <strong>Data Protection Board of India</strong> in the manner prescribed under Indian law.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                4. Third-Party Platforms, Google API Policy &amp; Cross-Border Processing
              </h2>
              <p className="text-apple-ink-muted">
                We <strong>never sell, rent, or trade</strong> your personal data or API tokens. To deliver core functionality, your requests are transmitted directly to services you authorize or underlying cloud infrastructure (including Supabase, Vercel,{" "}
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-apple-blue underline"
                >
                  Google / YouTube API Services
                </a>
                , and Meta Graph APIs for Facebook and Instagram), which may process data in regions outside India not restricted by the Central Government of India. {LEGAL_ENTITY.appName}&apos;s use and transfer of information received from Google APIs adheres to the{" "}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-apple-blue underline"
                >
                  Google API Services User Data Policy
                </a>
                , including Limited Use requirements.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                5. Data Retention &amp; Automatic Erasure
              </h2>
              <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
                <li>
                  <strong>Temporary Scheduled Videos:</strong> Media stored in our private bucket for scheduled Instagram Reels is automatically deleted shortly after publishing completes, upon cancellation, within 2 hours for unlinked orphan uploads, or within 7 days for historical cleanup.
                </li>
                <li>
                  <strong>OAuth Tokens &amp; Account Records:</strong> Retained only while connected/active. Disconnecting a channel immediately purges its tokens; deleting your account permanently removes your profile, keys, drafts, channels, tasks, stored videos, MCP tokens, and email-keyed rate-limit records while anonymizing administrative and MCP audit metadata (redacted MCP audit logs are retained up to 90 days for security monitoring).
                </li>
                <li>
                  <strong>Third-Party AI Clients (Opt-In):</strong> Data retrieved by an AI client you personally authorize via MCP is governed by that client&apos;s own privacy policy once transmitted. You may revoke any AI client instantly in <Link href="/settings" className="text-apple-blue underline">Settings &rarr; AI &amp; MCP Connections</Link>.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                6. Your Rights Under the DPDP Act, 2023 (Data Principal Rights)
              </h2>
              <p className="text-apple-ink-muted">
                Under Sections 11 to 14 of the DPDP Act, 2023, you have the right to:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
                <li>
                  <strong>Access Information:</strong> Request a summary of your personal data processed and third parties involved.
                </li>
                <li>
                  <strong>Correction &amp; Updating:</strong> Edit your display name, API key, channel settings, and drafts directly in <Link href="/settings" className="text-apple-blue underline">Settings</Link> or via grievance email.
                </li>
                <li>
                  <strong>Withdraw Consent &amp; Erasure (Right to be Forgotten):</strong> Disconnect any social channel in <Link href="/channels" className="text-apple-blue underline">Channels</Link>, permanently delete your account inside <strong>Settings &rarr; Danger Zone</strong> (or from the <Link href="/account-status" className="text-apple-blue underline">Account Status</Link> Danger Zone if your account is pending or restricted), or follow <Link href="/data-deletion" className="text-apple-blue underline">Data Deletion Instructions</Link>. Withdrawing consent does not affect processing carried out prior to withdrawal and terminates platform access requiring that data.
                </li>
                <li>
                  <strong>Nominate (Section 14):</strong> Designate a nominee who may exercise your data protection rights on your behalf in the event of your death or incapacity by emailing our Grievance Officer.
                </li>
                <li>
                  <strong>Grievance Redressal (Section 13):</strong> Lodge a complaint with our Grievance Officer first via the <Link href="/grievance" className="text-apple-blue underline">Grievance Redressal</Link> page, with the right to approach the Data Protection Board of India if unresolved.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                7. Eligibility &amp; Children&apos;s Privacy (Section 9)
              </h2>
              <p className="text-apple-ink-muted">
                {LEGAL_ENTITY.appName} is intended strictly for users aged <strong>18 years and above</strong>. We do not knowingly collect or track personal data of individuals under 18 years of age. If we become aware of unauthorized minor data, it will be erased immediately.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                8. Grievance Officer &amp; Contact
              </h2>
              <p className="text-apple-ink-muted">
                <strong>{LEGAL_ENTITY.grievanceOfficerName}</strong> ({LEGAL_ENTITY.grievanceOfficerTitle}) &mdash; Email:{" "}
                <a
                  href={`mailto:${LEGAL_ENTITY.contactEmail}`}
                  className="text-apple-blue underline font-mono"
                >
                  {LEGAL_ENTITY.contactEmail}
                </a>
                . View full statutory redressal timelines on our{" "}
                <Link href="/grievance" className="text-apple-blue underline">
                  Grievance Officer page
                </Link>{" "}
                and storage disclosures in our{" "}
                <Link href="/cookies" className="text-apple-blue underline">
                  Cookie &amp; Storage Policy
                </Link>
                .
              </p>
            </section>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
