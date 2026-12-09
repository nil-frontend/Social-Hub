export const LEGAL_ENTITY = {
  appName: "Social-Hub",
  grievanceOfficerName:
    process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME?.trim() || "Nilkantha Dwibedi",
  grievanceOfficerTitle: "Grievance Officer & Data Fiduciary Contact (India)",
  contactEmail:
    process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL?.trim() || "nilkanthadwibedi66@gmail.com",
  jurisdictionCountry: "Republic of India",
  lastUpdatedDisplay: "December 9, 2026",
} as const;
