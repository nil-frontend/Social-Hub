import React from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { signOut, getCurrentUser } from "@/app/actions/auth";
import { BrandIcon } from "@/components/ui/brand-logo";
import { UserNavDropdown } from "@/components/layout/user-nav-dropdown";
import { InstallAppButton } from "@/components/providers/pwa-provider";

export const GlobalNav = async () => {
  const user = await getCurrentUser();

  const avatarUrl =
    user?.user_metadata?.avatar_url || user?.user_metadata?.picture;
  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Creator";

  return (
    <header className="sticky top-0 z-50 min-h-[48px] bg-[#0a0a0a] text-white/90 px-4 sm:px-6 flex items-center justify-between border-b border-white/10 text-[12px] tracking-tight">
      <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-3">
        <Link href="/" prefetch={true} className="flex items-center gap-2 hover:opacity-90 transition-opacity shrink-0">
          <BrandIcon size={20} />
          <span className="font-semibold tracking-tight text-[13.5px] text-white">Social-Hub</span>
        </Link>

        <nav className="flex items-center gap-3 sm:gap-4 md:gap-5 text-[12px] text-white/70 whitespace-nowrap">
          <Link href="/dashboard" prefetch={true} className="hover:text-white transition-colors">
            Workspace
          </Link>
          <Link href="/privacy" prefetch={true} className="hidden sm:inline hover:text-white transition-colors">
            Privacy
          </Link>
          <Link href="/terms" prefetch={true} className="hidden sm:inline hover:text-white transition-colors">
            Terms
          </Link>
          <Link href="/grievance" prefetch={true} className="hidden md:inline hover:text-white transition-colors">
            Grievance
          </Link>
          <Link href="/data-deletion" prefetch={true} className="hidden md:inline hover:text-white transition-colors">
            Data Deletion
          </Link>
          <Link href="/cookies" prefetch={true} className="hidden md:inline hover:text-white transition-colors">
            Cookies
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <InstallAppButton variant="nav" />
          {user ? (
            <div className="flex items-center gap-2">
              <UserNavDropdown
                email={user.email || ""}
                displayName={displayName}
                avatarUrl={avatarUrl}
              />
              <form action={signOut} className="hidden sm:block">
                <button
                  type="submit"
                  className="flex items-center gap-1.5 text-[11.5px] bg-white/10 hover:bg-white/20 text-white/90 hover:text-white px-2.5 py-1 rounded-[4px] transition-colors cursor-pointer"
                  title="Sign Out"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </form>
            </div>
          ) : (
            <Link
              href="/login"
              prefetch={true}
              className="text-[12px] bg-white hover:bg-neutral-200 text-neutral-900 px-3 py-1 rounded-[4px] font-medium transition-colors"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};
