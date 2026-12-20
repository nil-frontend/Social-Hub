import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import { FileText, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service for Social-Hub under Indian IT Act 2000, IT Rules 2021, Copyright Act 1957, DPDP Act 2023, and platform API rules.",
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
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">
                Terms of Service
              </h1>
              <p className="text-xs text-apple-ink-muted">
                Last Updated: {LEGAL_ENTITY.lastUpdatedDisplay} &bull; Governed by Laws of the {LEGAL_ENTITY.jurisdictionCountry}
              </p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-5 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                1. Acceptance, Eligibility &amp; Platform API Binding Terms
              </h2>
              <p className="text-apple-ink-muted">
                By creating an account or accessing {LEGAL_ENTITY.appName}, you represent that you are at least <strong>18 years of age</strong> and legally competent to contract under the Indian Contract Act, 1872. You agree to be bound by these Terms of Service, our{" "}
                <Link href="/privacy" className="text-apple-blue underline">
                  Privacy Notice
                </Link>
                , and the applicable terms of integrated third-party platforms, including the{" "}
                <a
                  href="https://www.youtube.com/t/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-apple-blue underline"
                >
                  YouTube Terms of Service
                </a>
                , Google Privacy Policy, and{" "}
                <a
                  href="https://developers.facebook.com/terms/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-apple-blue underline"
                >
                  Meta Platform Terms
                </a>
                .
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                2. Permitted Creator Use &amp; Workspace Approval
              </h2>
              <p className="text-apple-ink-muted">
                {LEGAL_ENTITY.appName} provides multi-channel video preparation, metadata generation, playlist assignment, read-only channel insights, and scheduled distribution tools exclusively for channels and accounts you own or are legally authorized to manage. Workspace access requires verified email and administrator approval, and may be subject to configured time windows. You are solely responsible for safeguarding your login credentials, optional personal Gemini API keys, and any optional third-party AI / MCP connections (Personal Access Tokens or OAuth 2.1 clients) you choose to authorize.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                3. Prohibited Content &amp; User Obligations (IT Rules 2021 — Rule 3(1)(b))
              </h2>
              <p className="text-apple-ink-muted">
                Pursuant to Rule 3(1)(b) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, you agree that you shall <strong>not</strong> use {LEGAL_ENTITY.appName} to host, upload, generate metadata for, publish, schedule, transmit, or share any content that:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-apple-ink-muted">
                <li>
                  belongs to another person and over which you have no legal right, or infringes any copyright (Indian Copyright Act, 1957), trademark, patent, or proprietary right;
                </li>
                <li>
                  is obscene, pornographic, paedophilic, invasive of another&apos;s privacy (including bodily privacy), insulting or harassing on the basis of gender, racially or ethnically objectionable, promotes money laundering or illegal gambling, or is harmful to children;
                </li>
                <li>
                  deceives or misleads recipients about origin, impersonates another person, or knowingly communicates patently false or misleading information;
                </li>
                <li>
                  threatens the unity, integrity, defence, security, or sovereignty of India, friendly relations with foreign States, or public order, or incites any cognisable offence; or
                </li>
                <li>
                  contains software viruses, malicious URLs, SSRF payloads, or automated abuse designed to disrupt {LEGAL_ENTITY.appName} or third-party infrastructure, or otherwise violates any law in force in India.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                4. Intellectual Property &amp; AI-Generated Metadata
              </h2>
              <p className="text-apple-ink-muted">
                You retain 100% ownership of your original videos, thumbnails, and metadata. AI-assisted titles, descriptions, hooks, and tags produced via Google Gemini are provided as assistive drafts—you are solely responsible for reviewing accuracy, disclosures, copyright clearance, and regulatory compliance before publishing.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                5. Enforcement, Termination &amp; Lawful Disclosures (Rule 3(1)(c))
              </h2>
              <p className="text-apple-ink-muted">
                In accordance with Rule 3(1)(c) of the IT Rules, 2021, {LEGAL_ENTITY.appName} reserves the right to immediately suspend or terminate your account, cancel queued scheduled uploads, and purge offending storage artifacts in the event of non-compliance with these Terms. We will also comply with lawful orders issued by courts or authorized Indian government agencies under Section 69/69A of the IT Act, 2000 and applicable procedural law.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                6. Disclaimer of Warranties, Limitation of Liability &amp; Indemnity
              </h2>
              <p className="text-apple-ink-muted">
                {LEGAL_ENTITY.appName} is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. We do not guarantee uninterrupted availability of third-party APIs (YouTube, Facebook, Instagram, Gemini) and are not liable for platform quota exhaustion, API deprecations, rejected media containers, monetization demonetization, or copyright/community strikes arising from your published content. You agree to indemnify {LEGAL_ENTITY.grievanceOfficerName} / {LEGAL_ENTITY.appName} against claims arising from your uploaded content or violation of law or third-party platform rules.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                7. Grievance Redressal &amp; Governing Law
              </h2>
              <p className="text-apple-ink-muted">
                Complaints regarding content, intellectual property, or Terms violations may be filed with our Grievance Officer (see{" "}
                <Link href="/grievance" className="text-apple-blue underline">
                  Grievance Redressal
                </Link>
                ). These Terms are governed by the laws of the <strong>{LEGAL_ENTITY.jurisdictionCountry}</strong>, and disputes shall be subject to the exclusive jurisdiction of competent courts in India.
              </p>
            </section>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
