import Link from "next/link";
import { SubNavFrosted } from "@/components/layout/sub-nav-frosted";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ChannelCard } from "@/components/channels/channel-card";
import { getConnectedChannels } from "@/app/actions/channels";
import { Tv, Plus, CheckCircle2, AlertCircle, ArrowUpRight, Share2, Instagram } from "lucide-react";

interface ChannelsPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function ChannelsPage({ searchParams }: ChannelsPageProps) {
  const resolvedParams = await searchParams;
  const success = resolvedParams.success as string | undefined;
  const status = resolvedParams.status as string | undefined;
  const error = resolvedParams.error as string | undefined;
  const connectedPages = resolvedParams.connected_pages as string | undefined;
  const connectedInstagram = resolvedParams.connected_instagram as string | undefined;

  const channels = await getConnectedChannels();
  const isGoogleConfigured =
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_ID !== "placeholder-google-client-id";
  const isMetaConfigured =
    process.env.META_APP_ID &&
    process.env.META_APP_ID !== "placeholder-meta-app-id";

  const youtubeChannels = channels.filter((c) => c.platform === "youtube");
  const facebookChannels = channels.filter((c) => c.platform === "facebook");
  const instagramChannels = channels.filter((c) => c.platform === "instagram");

  return (
    <>
      <SubNavFrosted
        title="Connected Channels"
        subtitle="Manage Social Accounts"
        action={
          <div className="flex items-center gap-2">
            <a href="/api/auth/meta/connect">
              <AppleButton size="sm" variant="secondary">
                <Share2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Add Meta (FB & IG)</span>
              </AppleButton>
            </a>
            <a href="/api/auth/youtube/connect">
              <AppleButton size="sm">
                <Plus className="w-3.5 h-3.5" />
                <span>Add YouTube</span>
              </AppleButton>
            </a>
          </div>
        }
      />

      <DashboardLayout>
        <div className="space-y-6">
          {/* YouTube Success Banner */}
          {success === "channel_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>YouTube channel successfully connected and ready for distribution!</span>
              </div>
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary">
                  Distribute Video
                </AppleButton>
              </Link>
            </div>
          )}

          {/* Meta Success Banner */}
          {status === "meta_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Meta accounts connected successfully! ({connectedPages || "0"} Facebook Pages, {connectedInstagram || "0"} Instagram accounts).
                </span>
              </div>
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary">
                  Distribute Video
                </AppleButton>
              </Link>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200/60 text-[14px] text-rose-800 flex items-center gap-2.5 shadow-apple-soft">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>Connection failed: {decodeURIComponent(error)}</span>
            </div>
          )}

          {/* Meta Credentials Notice (if not configured yet) */}
          {!isMetaConfigured && (
            <AppleCard variant="parchment" className="p-5 border-blue-200/60 bg-blue-50/30">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Share2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-[15px] font-semibold text-apple-ink">
                      Meta App Credentials Setup (Facebook & Instagram)
                    </h4>
                    <p className="text-xs text-apple-ink-muted mt-0.5">
                      To connect your Facebook Pages and Instagram Reels, add your Meta App ID and Secret to <code className="bg-white/80 px-1 py-0.5 rounded text-[11px]">.env.local</code>.
                    </p>
                  </div>
                </div>
                <a
                  href="/docs/meta-setup"
                  className="inline-flex items-center gap-1.5 text-xs text-apple-blue font-medium hover:underline shrink-0"
                >
                  <span>Meta Setup Guide</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </AppleCard>
          )}

          {/* Header Info */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-apple-ink">
                Connected Social Accounts ({channels.length})
              </h2>
              <p className="text-[14px] text-apple-ink-muted">
                Each account is authenticated with encrypted tokens for parallel multi-platform publishing.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <AppleBadge variant="youtube">YouTube: {youtubeChannels.length}</AppleBadge>
              <AppleBadge variant="facebook">Facebook: {facebookChannels.length}</AppleBadge>
              <AppleBadge variant="instagram">Instagram: {instagramChannels.length}</AppleBadge>
            </div>
          </div>

          {/* Channel Grid or Empty State */}
          {channels.length > 0 ? (
            <div className="grid grid-cols-1 gap-4">
              {channels.map((channel) => (
                <ChannelCard key={channel.id} channel={channel} />
              ))}
            </div>
          ) : (
            <AppleCard variant="canvas" className="p-12 text-center flex flex-col items-center shadow-apple-soft">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
                  <Tv className="w-7 h-7" />
                </div>
                <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Share2 className="w-7 h-7" />
                </div>
                <div className="w-14 h-14 rounded-2xl bg-pink-50 text-pink-600 flex items-center justify-center">
                  <Instagram className="w-7 h-7" />
                </div>
              </div>
              <h3 className="text-xl font-semibold tracking-tight text-apple-ink mb-2">
                No channels connected yet
              </h3>
              <p className="text-[15px] text-apple-ink-muted max-w-md mb-6 leading-relaxed">
                Connect your YouTube channels or Meta accounts (Facebook Pages & Instagram Reels) to start distributing videos across all your audiences simultaneously.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <a href="/api/auth/youtube/connect">
                  <AppleButton size="md">
                    <Plus className="w-4 h-4" />
                    <span>Connect YouTube</span>
                  </AppleButton>
                </a>
                <a href="/api/auth/meta/connect">
                  <AppleButton size="md" variant="secondary">
                    <Share2 className="w-4 h-4 text-blue-600" />
                    <span>Connect Facebook & Instagram</span>
                  </AppleButton>
                </a>
              </div>

              <div className="mt-8 pt-6 border-t border-apple-divider-soft w-full max-w-sm flex items-center justify-center gap-2 text-xs text-apple-ink-muted">
                <AlertCircle className="w-3.5 h-3.5 text-apple-blue" />
                <span>Supports multiple channels across YouTube, Facebook, and Instagram</span>
              </div>
            </AppleCard>
          )}
        </div>
      </DashboardLayout>
    </>
  );
}
