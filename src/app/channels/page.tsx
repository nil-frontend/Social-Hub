import Link from "next/link";
import { SubNavFrosted } from "@/components/layout/sub-nav-frosted";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AppleBadge } from "@/components/ui/apple/badge";
import { ChannelCard } from "@/components/channels/channel-card";
import { getConnectedChannels } from "@/app/actions/channels";
import { Tv, Plus, CheckCircle2, AlertCircle, ArrowUpRight, Share2, Instagram, BookOpen, Layers } from "lucide-react";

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
  const currentTab = (resolvedParams.tab as string) || "all";

  const channels = await getConnectedChannels();
  const isGoogleConfigured =
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_ID !== "placeholder-google-client-id";
  const isFacebookConfigured =
    (process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_ID !== "placeholder-facebook-app-id") ||
    (process.env.META_APP_ID && process.env.META_APP_ID !== "placeholder-meta-app-id");
  const isInstagramConfigured =
    (process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_ID !== "placeholder-instagram-app-id") ||
    (process.env.META_APP_ID && process.env.META_APP_ID !== "placeholder-meta-app-id");

  const youtubeChannels = channels.filter((c) => c.platform === "youtube");
  const facebookChannels = channels.filter((c) => c.platform === "facebook");
  const instagramChannels = channels.filter((c) => c.platform === "instagram");

  const displayedChannels =
    currentTab === "youtube"
      ? youtubeChannels
      : currentTab === "facebook"
      ? facebookChannels
      : currentTab === "instagram"
      ? instagramChannels
      : channels;

  return (
    <>
      <SubNavFrosted
        title="Connected Channels"
        subtitle="Manage Social Accounts"
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <a href="/api/auth/youtube/connect">
              <AppleButton size="sm" variant="secondary" className="hover:border-red-300">
                <Tv className="w-3.5 h-3.5 text-red-600" />
                <span>+ Add YouTube</span>
              </AppleButton>
            </a>
            <a href="/api/auth/facebook/connect">
              <AppleButton size="sm" variant="secondary" className="hover:border-blue-300">
                <Share2 className="w-3.5 h-3.5 text-blue-600" />
                <span>+ Add Facebook Page</span>
              </AppleButton>
            </a>
            <a href="/api/auth/instagram/connect">
              <AppleButton size="sm" className="bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-700 hover:to-pink-600 text-white border-0">
                <Instagram className="w-3.5 h-3.5" />
                <span>+ Add Instagram</span>
              </AppleButton>
            </a>
          </div>
        }
      />

      <DashboardLayout>
        <div className="space-y-6">
          {/* YouTube Success Banner */}
          {success === "channel_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between gap-4 shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>YouTube channel successfully connected and verified!</span>
              </div>
              <Link href="/upload" className="shrink-0">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            </div>
          )}

          {/* Facebook Success Banner */}
          {status === "facebook_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between gap-4 shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Facebook Page successfully connected and verified! ({connectedPages || "1"} Page ready for posts & reels).
                </span>
              </div>
              <Link href="/upload" className="shrink-0">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            </div>
          )}

          {/* Instagram Success Banner */}
          {status === "instagram_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between gap-4 shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Instagram account successfully connected and verified! ({connectedInstagram || "1"} Account ready for Reels publishing).
                </span>
              </div>
              <Link href="/upload" className="shrink-0">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            </div>
          )}

          {/* Legacy Meta Success Banner */}
          {status === "meta_connected" && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-[14px] text-emerald-800 flex items-center justify-between gap-4 shadow-apple-soft">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Meta accounts connected successfully! ({connectedPages || "0"} Facebook Pages, {connectedInstagram || "0"} Instagram accounts).
                </span>
              </div>
              <Link href="/upload" className="shrink-0">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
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

          {/* Setup Guides Notice Cards if needed */}
          {(!isFacebookConfigured || !isInstagramConfigured) && (
            <AppleCard variant="parchment" className="p-5 border-blue-200/60 bg-blue-50/20">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <BookOpen className="w-5 h-5 text-apple-blue shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-[15px] font-semibold text-apple-ink">
                      Separate OAuth Setup Available
                    </h4>
                    <p className="text-xs text-apple-ink-muted mt-0.5">
                      Configure individual App IDs and Secrets for Facebook Pages and Instagram Reels without needing corporate Business Verification.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <a
                    href="https://github.com"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-blue-700 font-medium hover:underline"
                  >
                    <span>Facebook Guide</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                  <span className="text-apple-divider">|</span>
                  <a
                    href="https://github.com"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-pink-700 font-medium hover:underline"
                  >
                    <span>Instagram Guide</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </AppleCard>
          )}

          {/* Header Info & Filter Tabs */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-apple-ink">
                Connected Social Accounts ({channels.length})
              </h2>
              <p className="text-[14px] text-apple-ink-muted">
                Each account is independently authenticated with isolated OAuth flows and encrypted tokens.
              </p>
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-apple-parchment/80 rounded-xl border border-apple-hairline">
              <Link
                href="/channels?tab=all"
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                  currentTab === "all"
                    ? "bg-white text-apple-ink shadow-sm"
                    : "text-apple-ink-muted hover:text-apple-ink"
                }`}
              >
                All ({channels.length})
              </Link>
              <Link
                href="/channels?tab=youtube"
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                  currentTab === "youtube"
                    ? "bg-white text-red-600 shadow-sm font-semibold"
                    : "text-apple-ink-muted hover:text-apple-ink"
                }`}
              >
                YouTube ({youtubeChannels.length})
              </Link>
              <Link
                href="/channels?tab=facebook"
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                  currentTab === "facebook"
                    ? "bg-white text-blue-600 shadow-sm font-semibold"
                    : "text-apple-ink-muted hover:text-apple-ink"
                }`}
              >
                Facebook ({facebookChannels.length})
              </Link>
              <Link
                href="/channels?tab=instagram"
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                  currentTab === "instagram"
                    ? "bg-white text-pink-600 shadow-sm font-semibold"
                    : "text-apple-ink-muted hover:text-apple-ink"
                }`}
              >
                Instagram ({instagramChannels.length})
              </Link>
            </div>
          </div>

          {/* Channel Grid or Empty State */}
          {displayedChannels.length > 0 ? (
            <div className="grid grid-cols-1 gap-4">
              {displayedChannels.map((channel) => (
                <ChannelCard key={channel.id} channel={channel} />
              ))}
            </div>
          ) : (
            <AppleCard variant="canvas" className="p-10 text-center flex flex-col items-center shadow-apple-soft">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
                  <Tv className="w-6 h-6" />
                </div>
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Share2 className="w-6 h-6" />
                </div>
                <div className="w-12 h-12 rounded-2xl bg-pink-50 text-pink-600 flex items-center justify-center">
                  <Instagram className="w-6 h-6" />
                </div>
              </div>
              <h3 className="text-lg font-semibold tracking-tight text-apple-ink mb-1.5">
                {currentTab === "all"
                  ? "No social channels connected yet"
                  : `No ${currentTab.charAt(0).toUpperCase() + currentTab.slice(1)} accounts connected`}
              </h3>
              <p className="text-[14px] text-apple-ink-muted max-w-md mb-6 leading-relaxed">
                Connect your YouTube channels, Facebook Pages, or Instagram accounts to start publishing video content across all platforms.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl">
                <a
                  href="/api/auth/youtube/connect"
                  className="p-4 rounded-xl border border-red-200/60 bg-red-50/30 hover:bg-red-50/60 text-left transition-all group flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between mb-2">
                    <Tv className="w-5 h-5 text-red-600" />
                    <Plus className="w-4 h-4 text-red-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <div>
                    <h4 className="text-[14px] font-semibold text-apple-ink">YouTube Channel</h4>
                    <p className="text-[12px] text-apple-ink-muted mt-0.5">Google OAuth 2.0</p>
                  </div>
                </a>

                <a
                  href="/api/auth/facebook/connect"
                  className="p-4 rounded-xl border border-blue-200/60 bg-blue-50/30 hover:bg-blue-50/60 text-left transition-all group flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between mb-2">
                    <Share2 className="w-5 h-5 text-blue-600" />
                    <Plus className="w-4 h-4 text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <div>
                    <h4 className="text-[14px] font-semibold text-apple-ink">Facebook Page</h4>
                    <p className="text-[12px] text-apple-ink-muted mt-0.5">Pages & Reels OAuth</p>
                  </div>
                </a>

                <a
                  href="/api/auth/instagram/connect"
                  className="p-4 rounded-xl border border-pink-200/60 bg-pink-50/30 hover:bg-pink-50/60 text-left transition-all group flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between mb-2">
                    <Instagram className="w-5 h-5 text-pink-600" />
                    <Plus className="w-4 h-4 text-pink-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <div>
                    <h4 className="text-[14px] font-semibold text-apple-ink">Instagram Account</h4>
                    <p className="text-[12px] text-apple-ink-muted mt-0.5">Professional Reels OAuth</p>
                  </div>
                </a>
              </div>

              <div className="mt-8 pt-6 border-t border-apple-divider-soft w-full max-w-sm flex items-center justify-center gap-2 text-xs text-apple-ink-muted">
                <AlertCircle className="w-3.5 h-3.5 text-apple-blue" />
                <span>Separate, isolated authentication for YouTube, Facebook & Instagram</span>
              </div>
            </AppleCard>
          )}
        </div>
      </DashboardLayout>
    </>
  );
}
