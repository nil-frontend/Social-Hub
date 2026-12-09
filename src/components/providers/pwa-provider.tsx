"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Download, Smartphone, Share, PlusSquare, CheckCircle2, X, Monitor, WifiOff } from "lucide-react";
import { AppleButton } from "@/components/ui/apple/button";
import { BrandIcon } from "@/components/ui/brand-logo";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaContextValue {
  isInstalled: boolean;
  isOffline: boolean;
  canPromptNatively: boolean;
  isIos: boolean;
  triggerInstall: () => Promise<void>;
}

const PwaContext = createContext<PwaContextValue>({
  isInstalled: false,
  isOffline: false,
  canPromptNatively: false,
  isIos: false,
  triggerInstall: async () => {},
});

const BANNER_DISMISSED_KEY = "social_hub_pwa_banner_dismissed";

export function usePwaInstall() {
  return useContext(PwaContext);
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showFloatingPrompt, setShowFloatingPrompt] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const initialOffline = !window.navigator.onLine;
    setIsOffline(initialOffline);

    const handleOffline = () => {
      setIsOffline(true);
      setOfflineBannerDismissed(false);
      toast.error("Network connection lost. You are offline.", {
        id: "social-hub-network-status",
        duration: 4500,
      });
    };

    const handleOnline = () => {
      setIsOffline((wasOffline) => {
        if (wasOffline) {
          toast.success("Back online! Network connection restored.", {
            id: "social-hub-network-status",
            duration: 3500,
          });
        }
        return false;
      });
      setOfflineBannerDismissed(false);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    // Register service worker safely at root scope and purge legacy dev-poisoned v1 cache
    if ("caches" in window) {
      window.caches.delete("social-hub-shell-v1").catch(() => {});
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => {
          registration.update().catch(() => {});
        })
        .catch((err) => {
          console.warn("Service worker registration skipped:", err);
        });
    }

    const checkStandalone = () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true ||
      document.referrer.startsWith("android-app://");

    const standalone = checkStandalone();
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent;
    const iosDevice =
      /iphone|ipad|ipod/i.test(ua) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
    setIsIos(iosDevice);

    let dismissed = false;
    try {
      dismissed = localStorage.getItem(BANNER_DISMISSED_KEY) === "1";
    } catch {}

    if (!standalone && !dismissed && iosDevice) {
      setShowFloatingPrompt(true);
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      if (!checkStandalone() && !dismissed) {
        setShowFloatingPrompt(true);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowFloatingPrompt(false);
      setIsGuideOpen(false);
      toast.success("Social-Hub app installed successfully!");
    };

    const mediaQuery = window.matchMedia("(display-mode: standalone)");
    const handleDisplayModeChange = () => {
      setIsInstalled(checkStandalone());
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    mediaQuery.addEventListener?.("change", handleDisplayModeChange);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      mediaQuery.removeEventListener?.("change", handleDisplayModeChange);
    };
  }, []);

  const dismissFloatingPrompt = () => {
    setShowFloatingPrompt(false);
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, "1");
    } catch {}
  };

  const triggerInstall = useCallback(async () => {
    if (isInstalled) {
      toast.success("Social-Hub is already installed on this device.");
      return;
    }

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
          setShowFloatingPrompt(false);
        }
        return;
      } catch (err) {
        console.warn("Install prompt error:", err);
      }
    }

    setIsGuideOpen(true);
  }, [deferredPrompt, isInstalled]);

  return (
    <PwaContext.Provider
      value={{
        isInstalled,
        isOffline,
        canPromptNatively: Boolean(deferredPrompt),
        isIos,
        triggerInstall,
      }}
    >
      {/* Non-blocking live Offline Status Notification */}
      {isOffline && !offlineBannerDismissed && (
        <div
          className="pointer-events-none fixed top-[calc(3.25rem+env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[140] flex justify-center animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <div className="pointer-events-auto max-w-md w-full sm:w-auto flex items-center gap-2.5 rounded-[8px] bg-[#111827]/95 backdrop-blur-md text-white border border-white/15 shadow-[0_12px_32px_rgba(17,24,39,0.28)] px-3.5 py-2.5">
            <div className="w-7 h-7 rounded-[6px] bg-amber-500/20 border border-amber-400/30 flex items-center justify-center shrink-0">
              <WifiOff className="w-3.5 h-3.5 text-amber-300" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold leading-tight text-white">
                You&apos;re offline — network connection lost
              </p>
              <p className="text-[11px] text-white/70 leading-snug mt-0.5">
                Uploads, scheduling, and live sync require internet. Waiting to reconnect…
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOfflineBannerDismissed(true)}
              aria-label="Dismiss offline notice"
              className="p-1.5 rounded-[4px] text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {children}

      {/* Non-intrusive mobile/desktop floating install banner */}
      {showFloatingPrompt && !isInstalled && (
        <div
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-5 z-[75] sm:w-[340px] bg-white border border-neutral-200 rounded-[8px] shadow-[0_14px_40px_rgba(17,24,39,0.16)] p-3.5 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200"
          role="region"
          aria-label="Install Social-Hub app"
        >
          <BrandIcon size={36} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold text-neutral-900 leading-tight">
              Install Social-Hub App
            </p>
            <p className="text-[11px] text-neutral-500 mt-0.5 leading-snug">
              Launch in full-screen app mode on mobile, tablet, or desktop.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <AppleButton
              type="button"
              size="sm"
              onClick={() => void triggerInstall()}
            >
              Install
            </AppleButton>
            <button
              type="button"
              onClick={dismissFloatingPrompt}
              aria-label="Dismiss install prompt"
              className="p-2 rounded-[4px] text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Cross-Browser / iOS Safari Install Guide Modal */}
      {isGuideOpen && (
        <div
          className="fixed inset-0 z-[135] flex items-center justify-center p-4 bg-neutral-950/50 animate-in fade-in duration-150"
          onClick={() => setIsGuideOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white rounded-[8px] border border-neutral-200 shadow-apple-product overflow-hidden"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandIcon size={28} className="shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-[14.5px] font-semibold text-neutral-900">
                    Install Social-Hub App
                  </h3>
                  <p className="text-[11.5px] text-neutral-500">
                    Works on iPhone, iPad, Android, Windows &amp; Mac
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGuideOpen(false)}
                aria-label="Close install guide"
                className="w-9 h-9 sm:w-7 sm:h-7 rounded-[4px] flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5 text-[12.5px] text-neutral-700 overflow-y-auto flex-1">
              {isIos ? (
                <div className="p-3.5 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2.5">
                  <div className="flex items-center gap-2 font-semibold text-neutral-900">
                    <Smartphone className="w-4 h-4 text-apple-blue" />
                    <span>Install on iPhone &amp; iPad (Safari)</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-neutral-600 leading-relaxed">
                    <li className="flex items-start gap-1.5">
                      <span>1. Tap the</span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-neutral-200 text-neutral-900 font-medium">
                        <Share className="w-3 h-3" /> Share
                      </span>
                      <span>button in Safari&apos;s toolbar.</span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span>2. Scroll down and tap</span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-neutral-200 text-neutral-900 font-medium">
                        <PlusSquare className="w-3 h-3" /> Add to Home Screen
                      </span>
                      <span>.</span>
                    </li>
                    <li>3. Tap <strong>Add</strong> in the top corner to download the app icon.</li>
                  </ol>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
                    <div className="flex items-center gap-2 font-semibold text-neutral-900">
                      <Monitor className="w-4 h-4 text-apple-blue" />
                      <span>Desktop (Chrome / Edge / Safari)</span>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed">
                      Click the <strong>Install icon</strong> in the right side of your browser address bar, or open the browser menu and select <strong>Install Social-Hub</strong> (Chrome/Edge) or <strong>File &rarr; Add to Dock</strong> (Mac Safari).
                    </p>
                  </div>

                  <div className="p-3.5 rounded-[6px] bg-neutral-50 border border-neutral-200 space-y-2">
                    <div className="flex items-center gap-2 font-semibold text-neutral-900">
                      <Smartphone className="w-4 h-4 text-emerald-600" />
                      <span>Mobile / Tablet (Android &amp; iPadOS)</span>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed">
                      In Android Chrome/Edge, open the <strong>&#8942;</strong> menu and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>. On iPhone/iPad Safari, tap <strong>Share &rarr; Add to Home Screen</strong>.
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-neutral-200 bg-neutral-50 flex justify-end shrink-0">
              <AppleButton type="button" size="sm" onClick={() => setIsGuideOpen(false)}>
                Got It
              </AppleButton>
            </div>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

interface InstallAppButtonProps {
  variant?: "nav" | "sidebar" | "hero" | "card";
  collapsed?: boolean;
  showInstalledState?: boolean;
  className?: string;
}

export function InstallAppButton({
  variant = "sidebar",
  collapsed = false,
  showInstalledState = false,
  className,
}: InstallAppButtonProps) {
  const { isInstalled, triggerInstall } = usePwaInstall();

  if (isInstalled) {
    if (!showInstalledState) return null;
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>Installed App Mode</span>
      </span>
    );
  }

  if (variant === "nav") {
    return (
      <button
        type="button"
        onClick={() => void triggerInstall()}
        title="Install Social-Hub App"
        className={cn(
          "inline-flex items-center gap-1.5 text-[11.5px] bg-white/10 hover:bg-white/20 text-white/90 hover:text-white px-2.5 py-1.5 rounded-[4px] border border-white/10 transition-colors cursor-pointer shrink-0",
          className
        )}
      >
        <Download className="w-3 h-3" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (variant === "hero") {
    return (
      <AppleButton
        type="button"
        variant="secondary"
        size="lg"
        onClick={() => void triggerInstall()}
        className={cn("px-5", className)}
      >
        <Download className="w-4 h-4" />
        <span>Download App</span>
      </AppleButton>
    );
  }

  if (variant === "card") {
    return (
      <AppleButton
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => void triggerInstall()}
        className={className}
      >
        <Download className="w-3.5 h-3.5" />
        <span>Download / Install App</span>
      </AppleButton>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void triggerInstall()}
      title="Install Social-Hub App"
      className={cn(
        "group relative w-full flex items-center gap-2 min-h-[38px] md:min-h-[32px] md:h-8 rounded-[6px] text-[12.5px] text-neutral-700 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer",
        collapsed ? "justify-center px-0" : "px-2.5",
        className
      )}
    >
      <Download className="w-3.5 h-3.5 shrink-0" strokeWidth={1.65} />
      {!collapsed && <span>Install App</span>}
      {collapsed && (
        <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-full ml-2 px-2 py-1 rounded-[4px] bg-neutral-900 text-white text-[11px] font-medium whitespace-nowrap z-50">
          Install App
        </span>
      )}
    </button>
  );
}
