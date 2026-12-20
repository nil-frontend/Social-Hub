import type { Metadata, Viewport } from "next";
import "./globals.css";
import { GlobalNav } from "@/components/layout/global-nav";
import { PublicNavGate } from "@/components/layout/public-nav-gate";
import { ToastProvider } from "@/components/providers/toast-provider";
import { BatchUploadProvider } from "@/components/providers/batch-upload-provider";
import { PwaProvider } from "@/components/providers/pwa-provider";
import { CommandPalette } from "@/components/layout/command-palette";

function resolveMetadataBase(): URL {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured);
    } catch {}
  }
  if (process.env.VERCEL_URL) {
    return new URL(`https://${process.env.VERCEL_URL}`);
  }
  return new URL("http://localhost:3000");
}

const APP_TITLE = "Social-Hub | Multi-Account Social Video Distribution";
const APP_DESCRIPTION =
  "Distribute videos seamlessly to multiple YouTube channels, Facebook pages, and Instagram accounts from a single workspace.";

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: APP_TITLE,
    template: "%s | Social-Hub",
  },
  description: APP_DESCRIPTION,
  applicationName: "Social-Hub",
  keywords: [
    "Social-Hub",
    "video distribution",
    "YouTube uploader",
    "Instagram Reels scheduler",
    "Facebook Pages publisher",
    "multi-channel publishing",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Social-Hub",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    locale: "en_IN",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Social-Hub — Multi-Account Video Distribution & Staggered Publishing Studio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    images: ["/twitter-image"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Social-Hub",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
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
