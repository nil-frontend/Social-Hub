"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  UploadCloud,
  Calendar,
  Tv,
  BarChart3,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Menu,
  X,
  LogOut,
  Settings,
  ShieldCheck,
  MessageSquarePlus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandIcon } from "@/components/ui/brand-logo";
import { InstallAppButton } from "@/components/providers/pwa-provider";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import { signOut } from "@/app/actions/auth";

export interface AppShellProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  isAdmin?: boolean;
  user?: {
    email?: string;
    displayName?: string;
    avatarUrl?: string;
  } | null;
  children: React.ReactNode;
}

const BASE_NAV_ITEMS = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Distribute", href: "/upload", icon: UploadCloud },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Channels", href: "/channels", icon: Tv },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "History", href: "/history", icon: Clock },
  { label: "Feedback", href: "/feedback", icon: MessageSquarePlus },
  { label: "Settings", href: "/settings", icon: Settings },
];

const ADMIN_NAV_ITEM = { label: "Admin", href: "/admin", icon: ShieldCheck };

const SIDEBAR_STORAGE_KEY = "social_hub_sidebar_collapsed";

export const AppShell: React.FC<AppShellProps> = ({
  title,
  subtitle,
  action,
  isAdmin = false,
  user,
  children,
}) => {
  const navItems = isAdmin ? [...BASE_NAV_ITEMS, ADMIN_NAV_ITEM] : BASE_NAV_ITEMS;
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userAvatarError, setUserAvatarError] = useState(false);
  const userAvatarImgRef = useRef<HTMLImageElement | null>(null);
  const safeUserAvatarUrl = sanitizeSafeHttpsUrl(user?.avatarUrl);

  useEffect(() => {
    setUserAvatarError(false);
  }, [safeUserAvatarUrl]);

  useEffect(() => {
    const img = userAvatarImgRef.current;
    if (safeUserAvatarUrl && !userAvatarError && img && img.complete && img.naturalWidth === 0) {
      setUserAvatarError(true);
    }
  }, [safeUserAvatarUrl, userAvatarError]);

  // Restore persisted collapse state (default collapsed on 768px-1023px tablets for more canvas width)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved === "true" || (saved === null && window.innerWidth < 1024)) {
        setCollapsed(true);
      }
    } catch {}
  }, []);

  // Toggle sidebar with '[' keyboard shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;

      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleCollapse();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const openCommandPalette = () => {
    window.dispatchEvent(new Event("social-hub:open-cmdk"));
  };

  const renderNavLinks = (isCollapsed: boolean, closeMobile?: () => void) => (
    <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
      {navItems.map((item) => {
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={true}
            onClick={closeMobile}
            title={isCollapsed ? item.label : undefined}
            className={cn(
              "group relative flex items-center gap-2.5 min-h-[38px] md:min-h-[32px] md:h-8 rounded-[6px] text-[13px] transition-colors duration-150",
              isCollapsed ? "justify-center px-0" : "px-2.5",
              isActive
                ? "bg-white text-neutral-900 font-medium border border-neutral-200 shadow-apple-soft"
                : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100/80 border border-transparent"
            )}
          >
            <Icon
              className={cn(
                "w-4 h-4 shrink-0",
                isActive ? "text-neutral-900" : "text-neutral-500 group-hover:text-neutral-800"
              )}
              strokeWidth={1.65}
            />
            {!isCollapsed && <span className="truncate">{item.label}</span>}

            {isCollapsed && (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-full ml-2 px-2 py-1 rounded-[4px] bg-neutral-900 text-white text-[11px] font-medium whitespace-nowrap z-50">
                {item.label}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-[100dvh] bg-[#fafafa] text-neutral-900 flex">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={cn(
          "hidden md:flex flex-col shrink-0 bg-[#fafafa] border-r border-neutral-200 sticky top-0 h-screen transition-[width] duration-150 select-none z-30",
          collapsed ? "w-[56px]" : "w-[224px]"
        )}
      >
        {/* Brand & Collapse Header */}
        <div
          className={cn(
            "h-[48px] border-b border-neutral-200 flex items-center px-3 shrink-0",
            collapsed ? "justify-center" : "justify-between"
          )}
        >
          {!collapsed && (
            <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
              <BrandIcon size={20} />
              <span className="font-semibold text-[13.5px] tracking-tight text-neutral-900 truncate">
                Social-Hub
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={toggleCollapse}
            title={collapsed ? "Expand sidebar ([)" : "Collapse sidebar ([)"}
            className="p-1.5 rounded-[4px] text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" strokeWidth={1.65} />
            ) : (
              <PanelLeftClose className="w-4 h-4" strokeWidth={1.65} />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        {renderNavLinks(collapsed)}

        {/* Sidebar Footer: Account & Sign Out */}
        <div className="p-2 border-t border-neutral-200 shrink-0 space-y-1">
          {user && !collapsed && (
            <div className="px-2 py-1.5 flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-[4px] bg-neutral-200 text-neutral-700 text-[11px] font-semibold flex items-center justify-center overflow-hidden shrink-0">
                {safeUserAvatarUrl && !userAvatarError ? (
                  <img
                    ref={userAvatarImgRef}
                    src={safeUserAvatarUrl}
                    alt={user.displayName || "User"}
                    referrerPolicy="no-referrer"
                    onError={() => setUserAvatarError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (user.displayName || user.email || "U").charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-neutral-900 truncate">
                  {user.displayName || "Creator"}
                </p>
                {user.email && (
                  <p className="text-[10.5px] text-neutral-500 truncate">{user.email}</p>
                )}
              </div>
            </div>
          )}

          <InstallAppButton variant="sidebar" collapsed={collapsed} />

          <form action={signOut}>
            <button
              type="submit"
              title="Sign Out"
              className={cn(
                "w-full flex items-center gap-2 h-8 rounded-[6px] text-[12.5px] text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60 transition-colors cursor-pointer",
                collapsed ? "justify-center px-0" : "px-2.5"
              )}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.65} />
              {!collapsed && <span>Sign Out</span>}
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/40 md:hidden flex"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-[260px] max-w-[82vw] bg-[#fafafa] border-r border-neutral-200 h-full flex flex-col pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-[48px] border-b border-neutral-200 flex items-center justify-between px-3">
              <Link href="/dashboard" className="flex items-center gap-2" onClick={() => setMobileOpen(false)}>
                <BrandIcon size={20} />
                <span className="font-semibold text-[13.5px] text-neutral-900">Social-Hub</span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 rounded-[4px] text-neutral-500 hover:text-neutral-900"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavLinks(false, () => setMobileOpen(false))}
            <div className="p-2 border-t border-neutral-200 space-y-1">
              <InstallAppButton variant="sidebar" />
              <form action={signOut}>
                <button
                  type="submit"
                  className="w-full flex items-center gap-2 min-h-[38px] px-2.5 rounded-[6px] text-[12.5px] text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </form>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Responsive Sticky Top Bar */}
        <header className="sticky top-0 z-20 min-h-[48px] py-1.5 bg-white border-b border-neutral-200 px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 -ml-1.5 rounded-[4px] text-neutral-600 hover:bg-neutral-100"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <h1 className="text-[14px] font-semibold text-neutral-900 truncate">
              {title}
            </h1>
            {subtitle && (
              <span className="hidden md:inline text-[12.5px] text-neutral-400 truncate">
                / {subtitle}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end max-w-full">
            <button
              type="button"
              onClick={openCommandPalette}
              className="inline-flex items-center gap-2 h-8 px-2.5 rounded-[4px] bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 text-[12px] text-neutral-500 transition-colors cursor-pointer"
              title="Quick Jump (⌘K)"
              aria-label="Quick Jump"
            >
              <Search className="w-3.5 h-3.5 text-neutral-400" strokeWidth={1.65} />
              <span className="hidden sm:inline">Jump</span>
              <kbd className="hidden sm:inline text-[10px] font-mono text-neutral-400 bg-white border border-neutral-200 px-1 py-0.2 rounded-[2px]">
                ⌘K
              </kbd>
            </button>

            {action && <div className="flex items-center gap-2 flex-wrap">{action}</div>}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {children}
        </main>
      </div>
    </div>
  );
};
