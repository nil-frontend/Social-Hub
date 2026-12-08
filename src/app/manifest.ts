import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Social-Hub — Multi-Channel Video Studio",
    short_name: "Social-Hub",
    description:
      "Distribute and schedule videos across YouTube channels, Facebook Pages, and Instagram Reels from a single workspace.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#fafafa",
    theme_color: "#0a0a0a",
    categories: ["productivity", "social", "utilities"],
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Distribute Video",
        short_name: "Distribute",
        description: "Upload and distribute or schedule a video",
        url: "/upload",
        icons: [{ src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Content Calendar",
        short_name: "Calendar",
        description: "View and reschedule upcoming drops",
        url: "/calendar",
        icons: [{ src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Connected Channels",
        short_name: "Channels",
        description: "Manage YouTube, Facebook, and Instagram channels",
        url: "/channels",
        icons: [{ src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
