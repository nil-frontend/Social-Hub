import Link from "next/link";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleBadge } from "@/components/ui/apple/badge";
import { BrandIcon } from "@/components/ui/brand-logo";
import { InstallAppButton } from "@/components/providers/pwa-provider";
import {
  Tv,
  Layers,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Zap,
  Clock,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="flex flex-col min-h-[calc(100dvh-48px)] bg-[#fafafa]">
      {/* Hero Section */}
      <section className="py-14 sm:py-20 px-4 sm:px-6 text-center max-w-4xl mx-auto flex flex-col items-center">
        <div className="mb-5 flex items-center justify-center">
          <BrandIcon size={56} />
        </div>

        <AppleBadge variant="neutral" className="mb-5">
          <span className="w-1.5 h-1.5 rounded-[2px] bg-emerald-600" />
          YouTube, Facebook Pages & Instagram Reels
        </AppleBadge>

        <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-neutral-900 max-w-3xl leading-[1.1]">
          One video upload. <br />
          <span className="text-neutral-500">Every channel published.</span>
        </h1>

        <p className="mt-5 text-[16px] sm:text-[17px] text-neutral-600 max-w-2xl leading-relaxed">
          Connect multiple YouTube channels, Facebook Pages, and Instagram Professional accounts to distribute and schedule video content from a single minimalist workspace.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/dashboard">
            <AppleButton size="lg" className="px-6">
              <span>Open Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </AppleButton>
          </Link>
          <Link href="/channels">
            <AppleButton variant="secondary" size="lg" className="px-6">
              Connect Channels
            </AppleButton>
          </Link>
          <InstallAppButton variant="hero" />
        </div>
      </section>

      {/* Feature Tiles */}
      <section className="max-w-6xl mx-auto px-6 pb-20 w-full">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <AppleCard variant="canvas" className="p-6 flex flex-col justify-between">
            <div>
              <div className="w-9 h-9 rounded-[6px] bg-neutral-100 border border-neutral-200 flex items-center justify-center mb-4 text-neutral-800">
                <Tv className="w-4 h-4" strokeWidth={1.65} />
              </div>
              <h3 className="text-[16px] font-semibold tracking-tight text-neutral-900 mb-1.5">
                Multi-Platform OAuth
              </h3>
              <p className="text-[13.5px] text-neutral-600 leading-relaxed">
                Isolated OAuth flows for YouTube channels, Facebook Pages, and Instagram Professional accounts with AES-256-GCM token encryption.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-neutral-100 flex items-center gap-2 text-xs text-neutral-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Auto refresh & revocation detection
            </div>
          </AppleCard>

          <AppleCard variant="canvas" className="p-6 flex flex-col justify-between">
            <div>
              <div className="w-9 h-9 rounded-[6px] bg-neutral-100 border border-neutral-200 flex items-center justify-center mb-4 text-neutral-800">
                <Zap className="w-4 h-4" strokeWidth={1.65} />
              </div>
              <h3 className="text-[16px] font-semibold tracking-tight text-neutral-900 mb-1.5">
                Direct Resumable Streaming
              </h3>
              <p className="text-[13.5px] text-neutral-600 leading-relaxed">
                Stream files up to 1 GB straight from your browser to YouTube and Meta with pre-flight format checks and live progress telemetry.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-neutral-100 flex items-center gap-2 text-xs text-neutral-500">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              MP4, MOV & WebM validated
            </div>
          </AppleCard>

          <AppleCard variant="canvas" className="p-6 flex flex-col justify-between">
            <div>
              <div className="w-9 h-9 rounded-[6px] bg-neutral-100 border border-neutral-200 flex items-center justify-center mb-4 text-neutral-800">
                <Clock className="w-4 h-4" strokeWidth={1.65} />
              </div>
              <h3 className="text-[16px] font-semibold tracking-tight text-neutral-900 mb-1.5">
                Cross-Platform Scheduling
              </h3>
              <p className="text-[13.5px] text-neutral-600 leading-relaxed">
                Schedule YouTube, Facebook Pages, and Instagram Reels from a unified calendar with synced rescheduling and background workers.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-neutral-100 flex items-center gap-2 text-xs text-neutral-500">
              <Layers className="w-3.5 h-3.5 text-emerald-600" />
              Synced YT, FB & IG calendar queue
            </div>
          </AppleCard>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto py-6 px-4 border-t border-neutral-200 text-center text-xs text-neutral-500 bg-white">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>Social-Hub &bull; Multi-Channel Video Distribution Studio</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
            <Link href="/privacy" className="hover:text-neutral-900 transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-neutral-900 transition-colors">
              Terms of Service
            </Link>
            <Link href="/grievance" className="hover:text-neutral-900 transition-colors">
              Grievance Officer
            </Link>
            <Link href="/data-deletion" className="hover:text-neutral-900 transition-colors">
              Data Deletion
            </Link>
            <Link href="/cookies" className="hover:text-neutral-900 transition-colors">
              Cookies
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
