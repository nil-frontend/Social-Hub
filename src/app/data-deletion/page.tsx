import React from "react";
import Link from "next/link";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { Trash2, ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Data Deletion Instructions | Social-Hub",
  description: "User Data Deletion Callback & Instructions for Social-Hub.",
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
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-apple-ink">Data Deletion Instructions</h1>
              <p className="text-xs text-apple-ink-muted">Facebook & Meta Platform Data Removal</p>
            </div>
          </div>

          <div className="prose prose-sm text-apple-ink space-y-4 leading-relaxed">
            <p className="text-apple-ink-muted">
              According to Meta Platform rules, users have the right to request the deletion of any data collected by Social-Hub via Facebook Login or Instagram Graph API.
            </p>

            <h2 className="text-lg font-semibold text-apple-ink">How to Delete Your Data</h2>
            <ol className="list-decimal pl-5 space-y-2 text-apple-ink-muted">
              <li>
                <strong>Direct Disconnect (Instant):</strong> Log in to Social-Hub, navigate to <strong>Channels</strong>, and click the <em>Disconnect</em> (trash icon) button on any connected Facebook Page or Instagram account. All encrypted access tokens, refresh tokens, and channel metadata will be permanently purged from our database immediately.
              </li>
              <li>
                <strong>Remove via Facebook:</strong> Go to your Facebook profile &rarr; <em>Settings & Privacy &rarr; Settings &rarr; Apps and Websites</em>. Locate <strong>Social-Hub</strong> and click <strong>Remove</strong>.
              </li>
              <li>
                <strong>Manual Purge Request:</strong> Send an email to <code>nilkanthadwibedi66@gmail.com</code> with the subject <em>"Data Deletion Request"</em> specifying your account details. All associated database records will be erased within 24 hours.
              </li>
            </ol>
          </div>
        </AppleCard>
      </div>
    </div>
  );
}
