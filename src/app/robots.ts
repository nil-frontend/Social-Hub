import type { MetadataRoute } from "next";

function getBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "http://localhost:3000";
}

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/privacy",
          "/terms",
          "/data-deletion",
          "/grievance",
          "/cookies",
          "/opengraph-image",
          "/twitter-image",
          "/icons/",
        ],
        disallow: [
          "/dashboard",
          "/upload",
          "/calendar",
          "/channels",
          "/analytics",
          "/history",
          "/settings",
          "/admin",
          "/account-status",
          "/api/",
          "/auth/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
