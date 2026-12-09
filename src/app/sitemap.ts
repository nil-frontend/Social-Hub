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

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getBaseUrl();
  const lastModified = new Date("2026-12-09T00:00:00.000Z");

  return [
    { url: `${baseUrl}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${baseUrl}/privacy`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/terms`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/data-deletion`, lastModified, changeFrequency: "monthly", priority: 0.4 },
    { url: `${baseUrl}/grievance`, lastModified, changeFrequency: "monthly", priority: 0.4 },
    { url: `${baseUrl}/cookies`, lastModified, changeFrequency: "monthly", priority: 0.4 },
  ];
}
