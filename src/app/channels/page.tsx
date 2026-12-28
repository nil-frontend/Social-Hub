import Link from "next/link";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppleCard } from "@/components/ui/apple/card";
import { AppleButton } from "@/components/ui/apple/button";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ChannelCard } from "@/components/channels/channel-card";
import { InstagramConnectTrigger } from "@/components/channels/instagram-connect-modal";
import { InstagramTesterCard } from "@/components/channels/instagram-tester-card";
import { FacebookConnectTrigger } from "@/components/channels/facebook-connect-modal";
import { FacebookTesterCard } from "@/components/channels/facebook-tester-card";
import { getConnectedChannels } from "@/app/actions/channels";
import { getMyInstagramTesterRequestsAction } from "@/app/actions/instagram-requests";
import { getMyFacebookTesterRequestsAction } from "@/app/actions/facebook-requests";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { safeDecodeURIComponent } from "@/lib/storage/hosted-url";
import { resolveChannelConnectionError } from "@/lib/channels/oauth-errors";
import { Plus, AlertCircle, ArrowUpRight, BookOpen } from "lucide-react";

interface ChannelsPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function ChannelsPage({ searchParams }: ChannelsPageProps) {
  const resolvedParams = await searchParams;
  const success = resolvedParams.success as string | undefined;
  const status = resolvedParams.status as string | undefined;
  const error =
    typeof resolvedParams.error === "string" ? resolvedParams.error : undefined;
  const channelError = error
    ? resolveChannelConnectionError(safeDecodeURIComponent(error))
    : null;
  const connectedPages = resolvedParams.connected_pages as string | undefined;
  const connectedInstagram = resolvedParams.connected_instagram as string | undefined;
  const currentTab = (resolvedParams.tab as string) || "all";

  const [channels, testerRequests, fbTesterRequests] = await Promise.all([
    getConnectedChannels(),
    getMyInstagramTesterRequestsAction(),
    getMyFacebookTesterRequestsAction(),
  ]);
  const inactiveChannels = channels.filter((c) => !c.is_active);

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
    <WorkspaceShell
      title="Connected Channels"
      subtitle="Accounts & OAuth"
      action={
        <div className="flex items-center gap-1.5 flex-wrap">
          <a href="/api/auth/youtube/connect">
            <AppleButton size="sm" variant="secondary">
              <PlatformIcon platform="youtube" variant="brand" className="w-3.5 h-3.5" />
              <span>Add YouTube</span>
            </AppleButton>
          </a>
          <FacebookConnectTrigger>
            <AppleButton size="sm" variant="secondary">
              <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />
              <span>Add Facebook</span>
            </AppleButton>
          </FacebookConnectTrigger>
          <InstagramConnectTrigger>
            <AppleButton size="sm">
              <PlatformIcon platform="instagram" variant="mono" className="w-3.5 h-3.5" />
              <span>Add Instagram</span>
            </AppleButton>
          </InstagramConnectTrigger>
        </div>
      }
    >
      <div className="space-y-5">
        {success === "channel_connected" && (
          <AlertBanner
            variant="success"
            action={
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            }
          >
            YouTube channel successfully connected and verified.
          </AlertBanner>
        )}

        {status === "facebook_connected" && (
          <AlertBanner
            variant="success"
            action={
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            }
          >
            Facebook Page successfully connected and verified ({connectedPages || "1"} Page ready).
          </AlertBanner>
        )}

        {status === "instagram_connected" && (
          <AlertBanner
            variant="success"
            action={
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            }
          >
            Instagram account successfully connected and verified ({connectedInstagram || "1"} account ready for Reels).
          </AlertBanner>
        )}

        {status === "meta_connected" && (
          <AlertBanner
            variant="success"
            action={
              <Link href="/upload">
                <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                  Distribute Video
                </AppleButton>
              </Link>
            }
          >
            Meta accounts connected ({connectedPages || "0"} Facebook Pages, {connectedInstagram || "0"} Instagram accounts).
          </AlertBanner>
        )}

        {channelError && (
          <AlertBanner
            variant="error"
            title={channelError.title}
            action={
              channelError.actionHref && channelError.actionLabel ? (
                <a
                  href={channelError.actionHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0"
                >
                  <AppleButton size="sm" variant="secondary" className="whitespace-nowrap">
                    <span>{channelError.actionLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </AppleButton>
                </a>
              ) : undefined
            }
          >
            <div className="space-y-1">
              <p>{channelError.message}</p>
              {channelError.showFacebookTip && (
                <p className="text-xs opacity-90">
                  Tip: If this happened while connecting Facebook or Instagram, try logging out of your Facebook account on{" "}
                  <a
                    href="https://www.facebook.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-medium"
                  >
                    facebook.com
                  </a>{" "}
                  first, then try again.
                </p>
              )}
            </div>
          </AlertBanner>
        )}

        {inactiveChannels.length > 0 && (
          <AlertBanner
            variant="warning"
            title="Authorization attention needed"
          >
            {inactiveChannels.map((c) => c.account_name).join(", ")} {inactiveChannels.length > 1 ? "are" : "is"} paused or expired. Resume or reconnect using the buttons above.
          </AlertBanner>
        )}

        {(!isFacebookConfigured || !isInstagramConfigured) && (
          <AppleCard variant="parchment" className="p-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <BookOpen className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-[13.5px] font-semibold text-neutral-900">
                    Separate OAuth Credentials Supported
                  </h4>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Configure individual App IDs and Secrets for Facebook Pages and Instagram Reels in your environment variables.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 text-xs text-apple-blue">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>docs/setup-guides/FACEBOOK_SETUP_GUIDE.md</span>
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              </div>
            </div>
          </AppleCard>
        )}

        <InstagramTesterCard initialRequests={testerRequests} />
        <FacebookTesterCard initialRequests={fbTesterRequests} />

        {/* Header Info & Filter Tabs */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-neutral-900 tabular-nums">
              Social Accounts ({channels.length})
            </h2>
            <p className="text-xs text-neutral-500">
              Isolated OAuth flows and AES-256-GCM encrypted tokens per connected channel.
            </p>
          </div>

          <div className="flex items-center flex-wrap sm:flex-nowrap gap-1 p-1 bg-neutral-100 rounded-[6px] border border-neutral-200 max-w-full overflow-x-auto">
            <Link
              href="/channels?tab=all"
              className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] text-xs font-medium transition-colors tabular-nums whitespace-nowrap shrink-0 ${currentTab === "all"
                  ? "bg-white text-neutral-900 shadow-apple-soft"
                  : "text-neutral-500 hover:text-neutral-900"
                }`}
            >
              All ({channels.length})
            </Link>
            <Link
              href="/channels?tab=youtube"
              className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] text-xs font-medium transition-colors tabular-nums whitespace-nowrap shrink-0 ${currentTab === "youtube"
                  ? "bg-white text-red-600 shadow-apple-soft"
                  : "text-neutral-500 hover:text-neutral-900"
                }`}
            >
              YouTube ({youtubeChannels.length})
            </Link>
            <Link
              href="/channels?tab=facebook"
              className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] text-xs font-medium transition-colors tabular-nums whitespace-nowrap shrink-0 ${currentTab === "facebook"
                  ? "bg-white text-blue-600 shadow-apple-soft"
                  : "text-neutral-500 hover:text-neutral-900"
                }`}
            >
              Facebook ({facebookChannels.length})
            </Link>
            <Link
              href="/channels?tab=instagram"
              className={`px-2.5 py-1.5 sm:py-1 rounded-[4px] text-xs font-medium transition-colors tabular-nums whitespace-nowrap shrink-0 ${currentTab === "instagram"
                  ? "bg-white text-fuchsia-600 shadow-apple-soft"
                  : "text-neutral-500 hover:text-neutral-900"
                }`}
            >
              Instagram ({instagramChannels.length})
            </Link>
          </div>
        </div>

        {displayedChannels.length > 0 ? (
          <div className="grid grid-cols-1 gap-3">
            {displayedChannels.map((channel) => (
              <ChannelCard key={channel.id} channel={channel} />
            ))}
          </div>
        ) : (
          <AppleCard variant="canvas" className="p-10 text-center flex flex-col items-center">
            <div className="flex items-center gap-2.5 mb-4">
              <PlatformIcon platform="youtube" variant="badge" badgeClassName="w-10 h-10 rounded-[6px]" iconClassName="w-5 h-5" />
              <PlatformIcon platform="facebook" variant="badge" badgeClassName="w-10 h-10 rounded-[6px]" iconClassName="w-5 h-5" />
              <PlatformIcon platform="instagram" variant="badge" badgeClassName="w-10 h-10 rounded-[6px]" iconClassName="w-5 h-5" />
            </div>
            <h3 className="text-[16px] font-semibold text-neutral-900 mb-1">
              {currentTab === "all"
                ? "No social channels connected yet"
                : `No ${currentTab.charAt(0).toUpperCase() + currentTab.slice(1)} accounts connected`}
            </h3>
            <p className="text-[13px] text-neutral-500 max-w-md mb-6 leading-relaxed">
              Connect your YouTube channels, Facebook Pages, or Instagram Professional accounts to publish across all platforms.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl">
              <a
                href="/api/auth/youtube/connect"
                className="p-4 rounded-[6px] border border-neutral-200 bg-white hover:border-neutral-300 text-left transition-colors group flex flex-col justify-between"
              >
                <div className="flex items-center justify-between mb-2">
                  <PlatformIcon platform="youtube" variant="brand" className="w-4 h-4" />
                  <Plus className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
                </div>
                <div>
                  <h4 className="text-[13.5px] font-semibold text-neutral-900">YouTube Channel</h4>
                  <p className="text-[11.5px] text-neutral-500 mt-0.5">Google OAuth 2.0</p>
                </div>
              </a>

              <FacebookConnectTrigger
                asButton
                className="p-4 rounded-[6px] border border-neutral-200 bg-white hover:border-neutral-300 text-left transition-colors group flex flex-col justify-between cursor-pointer w-full"
              >
                <div className="flex items-center justify-between mb-2">
                  <PlatformIcon platform="facebook" variant="brand" className="w-4 h-4" />
                  <Plus className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
                </div>
                <div>
                  <h4 className="text-[13.5px] font-semibold text-neutral-900">Facebook Page</h4>
                  <p className="text-[11.5px] text-neutral-500 mt-0.5">Pages &amp; Reels OAuth</p>
                </div>
              </FacebookConnectTrigger>

              <InstagramConnectTrigger className="p-4 rounded-[6px] border border-neutral-200 bg-white hover:border-neutral-300 text-left transition-colors group flex flex-col justify-between cursor-pointer">
                <div className="flex items-center justify-between mb-2">
                  <PlatformIcon platform="instagram" variant="brand" className="w-4 h-4" />
                  <Plus className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
                </div>
                <div>
                  <h4 className="text-[13.5px] font-semibold text-neutral-900">Instagram Account</h4>
                  <p className="text-[11.5px] text-neutral-500 mt-0.5">Professional Reels OAuth</p>
                </div>
              </InstagramConnectTrigger>
            </div>

            <div className="mt-6 pt-4 border-t border-neutral-100 w-full max-w-sm flex items-center justify-center gap-1.5 text-xs text-neutral-400">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Isolated OAuth flows for YouTube, Facebook & Instagram</span>
            </div>
          </AppleCard>
        )}
      </div>
    </WorkspaceShell>
  );
}
