import type { Metadata, Viewport } from "next";
import "./globals.css";
import { GlobalNav } from "@/components/layout/global-nav";
import { PublicNavGate } from "@/components/layout/public-nav-gate";
import { ToastProvider } from "@/components/providers/toast-provider";
import { BatchUploadProvider } from "@/components/providers/batch-upload-provider";
import { PwaProvider } from "@/components/providers/pwa-provider";
import { CommandPalette } from "@/components/layout/command-palette";

export const metadata: Metadata = {
  title: "Social-Hub | Multi-Account Social Video Distribution",
  description:
    "Distribute videos seamlessly to multiple YouTube channels, Facebook pages, and Instagram accounts from a single workspace.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Social-Hub",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0a0a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-[100dvh] bg-[#fafafa] text-neutral-900 antialiased">
        <PwaProvider>
          <PublicNavGate>
            <GlobalNav />
          </PublicNavGate>
          <BatchUploadProvider>
            {children}
          </BatchUploadProvider>
          <CommandPalette />
          <ToastProvider />
        </PwaProvider>
      </body>
    </html>
  );
}
