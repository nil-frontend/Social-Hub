import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { LEGAL_ENTITY } from "@/lib/legal/constants";
import { Scale, ArrowLeft, Mail, Clock, ShieldAlert } from "lucide-react";

export const metadata = {
  title: "Grievance Redressal & Officer",
  description:
    "Grievance Officer details and statutory redressal timelines for Social-Hub under India IT Rules 2021 and DPDP Act 2023.",
};

export default function GrievancePage() {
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
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">
                Grievance Redressal Mechanism
              </h1>
              <p className="text-xs text-apple-ink-muted">
                Published pursuant to Rule 3(2) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 &amp; Section 13 of the Digital Personal Data Protection Act, 2023 (India)
              </p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-5 leading-relaxed">
            <section className="p-4 rounded-xl bg-apple-parchment/60 border border-apple-hairline space-y-2">
              <h2 className="text-base font-semibold text-apple-ink m-0">
                1. Designated Grievance Officer Details
              </h2>
              <div className="text-xs sm:text-[13px] text-apple-ink-muted space-y-1">
                <p className="m-0">
                  <strong className="text-apple-ink">Name:</strong>{" "}
                  {LEGAL_ENTITY.grievanceOfficerName}
                </p>
                <p className="m-0">
                  <strong className="text-apple-ink">Designation:</strong>{" "}
                  {LEGAL_ENTITY.grievanceOfficerTitle}
                </p>
                <p className="m-0">
                  <strong className="text-apple-ink">Location:</strong>{" "}
                  {LEGAL_ENTITY.jurisdictionCountry}
                </p>
                <p className="m-0 flex items-center gap-1.5 flex-wrap">
                  <strong className="text-apple-ink">Email:</strong>
                  <a
                    href={`mailto:${LEGAL_ENTITY.contactEmail}?subject=Social-Hub%20Grievance%20Report`}
                    className="inline-flex items-center gap-1 text-apple-blue underline font-mono"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{LEGAL_ENTITY.contactEmail}</span>
                  </a>
                </p>
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink flex items-center gap-2">
                <Clock className="w-4 h-4 text-apple-ink-muted" />
                <span>2. Statutory Response &amp; Disposal Timelines</span>
              </h2>
              <ul className="list-disc pl-5 space-y-1.5 text-apple-ink-muted">
                <li>
                  <strong>Acknowledgment (within 24 hours):</strong> Every complaint or privacy/data-principal grievance received by email is acknowledged within 24 hours with a unique reference response.
                </li>
                <li>
                  <strong>Resolution (within 15 days):</strong> All general grievances regarding Terms compliance, access restrictions, account security, or DPDP Act 2023 rights (access, correction, consent withdrawal, erasure, or nominee registration under Section 14) are disposed of within 15 days from receipt.
                </li>
                <li>
                  <strong>Urgent Safety &amp; Dignity Takedowns (within 24 hours):</strong> Complaints under Rule 3(2)(b) involving non-consensual intimate imagery, impersonation, or morphed content will be acted upon within 24 hours by disabling scheduled tasks and terminating offending access.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink">
                3. How to Submit a Grievance or DPDP Request
              </h2>
              <p className="text-apple-ink-muted">
                Email{" "}
                <a
                  href={`mailto:${LEGAL_ENTITY.contactEmail}`}
                  className="text-apple-blue underline font-mono"
                >
                  {LEGAL_ENTITY.contactEmail}
                </a>{" "}
                from your registered address (or attach verifiable identity details if acting as a legal representative or nominee under Section 14 of the DPDP Act, 2023) with:
              </p>
              <ol className="list-decimal pl-5 space-y-1 text-apple-ink-muted">
                <li>Your full name and registered Social-Hub account email.</li>
                <li>
                  Clear nature of request (e.g., Data Access, Correction, Consent Withdrawal, Erasure, Nominee Designation, Copyright/Rule 3(1)(b) Complaint, or Account Suspension Appeal).
                </li>
                <li>Supporting URLs, task IDs, or screenshots where applicable.</li>
              </ol>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-apple-ink flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-apple-ink-muted" />
                <span>4. Escalation to the Data Protection Board of India</span>
              </h2>
              <p className="text-apple-ink-muted">
                Under the Digital Personal Data Protection Act, 2023, you must first exhaust this Grievance Redressal mechanism. If your personal-data grievance remains unresolved after the statutory period or you are dissatisfied with the resolution, you have the right to escalate a complaint to the{" "}
                <strong>Data Protection Board of India (DPBI)</strong> in the manner prescribed by the Central Government.
              </p>
            </section>

            <div className="pt-4 border-t border-apple-hairline flex flex-wrap gap-4 text-xs text-apple-ink-muted">
              <Link href="/privacy" className="text-apple-blue underline">
                Privacy Policy &amp; DPDP Notice
              </Link>
              <Link href="/terms" className="text-apple-blue underline">
                Terms of Service
              </Link>
              <Link href="/data-deletion" className="text-apple-blue underline">
                Data Deletion Instructions
              </Link>
              <Link href="/cookies" className="text-apple-blue underline">
                Cookie &amp; Storage Policy
              </Link>
            </div>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
