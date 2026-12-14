"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { InstagramPreConnectModal } from "@/components/channels/instagram-connect-modal";
import {
  LayoutDashboard,
  UploadCloud,
  Calendar,
  Tv,
  BarChart3,
  Clock,
  Search,
  Plus,
  X,
  Settings,
  MessageSquarePlus,
} from "lucide-react";

export const CommandPalette: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [igModalOpen, setIgModalOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };

    const onOpenEvent = () => setOpen(true);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("social-hub:open-cmdk", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("social-hub:open-cmdk", onOpenEvent);
    };
  }, []);

  const navigate = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  if (!open && !igModalOpen) return null;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[100] bg-neutral-950/35 flex items-start justify-center pt-[14vh] px-4"
          onClick={() => setOpen(false)}
        >
      <div
        className="w-full max-w-lg bg-white border border-neutral-200 rounded-[8px] shadow-apple-product overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Quick Navigation" className="w-full">
          <div className="flex items-center gap-2 px-3.5 h-11 border-b border-neutral-200">
            <Search className="w-4 h-4 text-neutral-400 shrink-0" strokeWidth={1.65} />
            <Command.Input
              autoFocus
              placeholder="Jump to page or action..."
              className="w-full text-[13.5px] text-neutral-900 placeholder:text-neutral-400 bg-transparent outline-none"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-[4px] text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 cursor-pointer"
              aria-label="Close command palette"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <Command.List className="max-h-72 overflow-y-auto p-1.5 space-y-1">
            <Command.Empty className="py-8 text-center text-xs text-neutral-500">
              No matching command found.
            </Command.Empty>

            <Command.Group
              heading="Workspace"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-neutral-400 [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider"
            >
              {[
                { label: "Overview", href: "/dashboard", icon: LayoutDashboard, shortcut: "G D" },
                { label: "Distribute Video", href: "/upload", icon: UploadCloud, shortcut: "G U" },
                { label: "Content Calendar", href: "/calendar", icon: Calendar, shortcut: "G C" },
                { label: "Connected Channels", href: "/channels", icon: Tv, shortcut: "G H" },
                { label: "Analytics", href: "/analytics", icon: BarChart3, shortcut: "G A" },
                { label: "Publish History", href: "/history", icon: Clock, shortcut: "G L" },
                { label: "Report Bug / Feature Request", href: "/feedback", icon: MessageSquarePlus, shortcut: "G F" },
                { label: "Settings & AI Key", href: "/settings", icon: Settings, shortcut: "G S" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Command.Item
                    key={item.href}
                    value={item.label}
                    onSelect={() => navigate(item.href)}
                    className="flex items-center justify-between px-2.5 py-2 rounded-[4px] text-[13px] text-neutral-700 aria-selected:bg-neutral-100 aria-selected:text-neutral-900 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-neutral-500" strokeWidth={1.65} />
                      <span>{item.label}</span>
                    </div>
                    <kbd className="text-[10px] font-mono text-neutral-400 bg-neutral-50 border border-neutral-200 px-1.5 py-0.5 rounded-[2px]">
                      {item.shortcut}
                    </kbd>
                  </Command.Item>
                );
              })}
            </Command.Group>

            <Command.Group
              heading="Quick Actions"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-neutral-400 [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider"
            >
              <Command.Item
                value="Connect YouTube Channel"
                onSelect={() => {
                  setOpen(false);
                  window.location.href = "/api/auth/youtube/connect";
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-[13px] text-neutral-700 aria-selected:bg-neutral-100 aria-selected:text-neutral-900 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-neutral-500" strokeWidth={1.65} />
                <span>Connect YouTube Channel</span>
              </Command.Item>
              <Command.Item
                value="Connect Facebook Page"
                onSelect={() => {
                  setOpen(false);
                  window.location.href = "/api/auth/facebook/connect";
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-[13px] text-neutral-700 aria-selected:bg-neutral-100 aria-selected:text-neutral-900 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-neutral-500" strokeWidth={1.65} />
                <span>Connect Facebook Page</span>
              </Command.Item>
              <Command.Item
                value="Connect Instagram Account"
                onSelect={() => {
                  setOpen(false);
                  setIgModalOpen(true);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-[13px] text-neutral-700 aria-selected:bg-neutral-100 aria-selected:text-neutral-900 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-neutral-500" strokeWidth={1.65} />
                <span>Connect Instagram Account</span>
              </Command.Item>
            </Command.Group>
          </Command.List>

          <div className="px-3.5 py-2 border-t border-neutral-100 bg-neutral-50 flex items-center justify-between text-[11px] text-neutral-400">
            <span>Select with ↑↓ and Enter</span>
            <span>ESC to close</span>
          </div>
        </Command>
      </div>
    </div>
      )}

      <InstagramPreConnectModal
        isOpen={igModalOpen}
        onClose={() => setIgModalOpen(false)}
        onProceed={() => {
          setIgModalOpen(false);
          window.location.href = "/api/auth/instagram/connect";
        }}
      />
    </>
  );
};
