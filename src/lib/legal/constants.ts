const DEFAULT_GRIEVANCE_EMAIL = "nilkanthadwibedi66@gmail.com";

/**
 * Resolves the statutory Grievance Officer email while rejecting template placeholders.
 */
function resolveGrievanceContactEmail(): string {
  const configured = process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL?.trim();
  if (!configured) return DEFAULT_GRIEVANCE_EMAIL;

  const lower = configured.toLowerCase();
  if (
    lower.endsWith("@example.com") ||
    lower.endsWith("@example.org") ||
    lower.endsWith("@example.net") ||
    lower.includes("your-grievance-email") ||
    lower.includes("placeholder")
  ) {
    return DEFAULT_GRIEVANCE_EMAIL;
  }

  return configured;
}

export const LEGAL_ENTITY = {
  appName: "Social-Hub",
  grievanceOfficerName:
    process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME?.trim() || "Nilkantha Dwibedi",
  grievanceOfficerTitle: "Grievance Officer & Data Fiduciary Contact (India)",
  contactEmail: resolveGrievanceContactEmail(),
  jurisdictionCountry: "Republic of India",
  lastUpdatedDisplay: "December 20, 2026",
  dpdpConsentVersion: "2026-12-13",
} as const;
