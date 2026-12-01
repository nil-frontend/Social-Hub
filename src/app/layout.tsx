import type { Metadata } from "next";
import "./globals.css";
import { GlobalNav } from "@/components/layout/global-nav";
import { PublicNavGate } from "@/components/layout/public-nav-gate";
import { ToastProvider } from "@/components/providers/toast-provider";
import { BatchUploadProvider } from "@/components/providers/batch-upload-provider";
import { CommandPalette } from "@/components/layout/command-palette";

export const metadata: Metadata = {
  title: "Social-Hub | Multi-Account Social Video Distribution",
  description:
    "Distribute videos seamlessly to multiple YouTube channels, Facebook pages, and Instagram accounts from a single workspace.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fafafa] text-neutral-900 antialiased">
        <PublicNavGate>
          <GlobalNav />
        </PublicNavGate>
        <BatchUploadProvider>
          {children}
        </BatchUploadProvider>
        <CommandPalette />
        <ToastProvider />
      </body>
    </html>
  );
}
