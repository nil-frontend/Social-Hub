import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid account or resource ID format.");

export const youtubeInitiateSchema = z.object({
  socialAccountId: uuidSchema,
  title: z.string().trim().min(1, "Video title is required.").max(100, "YouTube title max 100 chars."),
  description: z.string().max(5000).optional().default(""),
  privacyStatus: z.enum(["public", "unlisted", "private"]).optional().default("private"),
  madeForKids: z.boolean().optional().default(false),
  tags: z.array(z.string().max(60)).max(50).optional().default([]),
  categoryId: z
    .string()
    .regex(/^\d{1,4}$/, "Invalid YouTube categoryId.")
    .optional()
    .default("22"),
  scheduledPublishAt: z.string().datetime({ offset: true }).nullable().optional().default(null),
  fileSize: z
    .number()
    .int()
    .positive("File size must be greater than 0 bytes.")
    .max(256 * 1024 * 1024 * 1024, "File size exceeds maximum YouTube limit."),
  mimeType: z
    .string()
    .regex(/^video\/[a-zA-Z0-9.+_-]{1,64}$/, "Invalid video MIME type.")
    .optional()
    .default("video/mp4"),
});

export const youtubeVerifySchema = z.object({
  uploadUrl: z
    .string()
    .url("Valid uploadUrl is required.")
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return (
          parsed.protocol === "https:" &&
          (parsed.hostname === "www.googleapis.com" ||
            parsed.hostname === "upload.youtube.com") &&
          !parsed.username &&
          !parsed.password &&
          parsed.port === "" &&
          parsed.pathname.startsWith("/upload/youtube/")
        );
      } catch {
        return false;
      }
    }, "uploadUrl must be a valid Google YouTube resumable upload URL."),
  fileSize: z.number().nonnegative().optional().default(0),
  taskId: uuidSchema.optional().nullable(),
});

export const facebookInitiateSchema = z.object({
  socialAccountId: uuidSchema,
  fileSize: z.number().int().positive("File size must be greater than 0 bytes."),
});

const safeMetaIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,128}$/, "Invalid Meta identifier format.");

export const facebookFinishSchema = z
  .object({
    socialAccountId: uuidSchema,
    uploadSessionId: safeMetaIdSchema.optional().nullable(),
    videoId: safeMetaIdSchema.optional().nullable(),
    hostedVideoUrl: z
      .string()
      .trim()
      .max(2048, "URL must be under 2048 characters.")
      .url("Valid hostedVideoUrl is required.")
      .optional()
      .nullable(),
    title: z.string().max(255).optional().default("Untitled Video"),
    description: z.string().max(5000).optional().default(""),
    scheduledPublishAt: z.string().datetime({ offset: true }).nullable().optional().default(null),
    taskId: uuidSchema.optional().nullable(),
  })
  .refine((data) => Boolean(data.uploadSessionId || data.hostedVideoUrl), {
    message: "Either uploadSessionId or hostedVideoUrl is required.",
  });

export const instagramInitiateSchema = z.object({
  socialAccountId: uuidSchema,
  caption: z.string().max(2200).optional().default(""),
  scheduledPublishAt: z.string().datetime({ offset: true }).nullable().optional().default(null),
  hostedVideoUrl: z.string().trim().max(2048, "URL must be under 2048 characters.").url("Valid hostedVideoUrl is required.").nullable().optional().default(null),
});

const metaContainerIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,128}$/, "Invalid Instagram containerId format.");

export const instagramStatusSchema = z.object({
  socialAccountId: uuidSchema,
  containerId: metaContainerIdSchema,
});

export const instagramPublishSchema = z.object({
  socialAccountId: uuidSchema,
  containerId: metaContainerIdSchema,
  taskId: uuidSchema.optional().nullable(),
});

export const signedUploadSchema = z.object({
  filename: z.string().min(1, "Filename is required.").max(255),
  contentType: z.string().min(1).optional().default("video/mp4"),
  fileSize: z
    .number()
    .int()
    .positive("File size must be positive.")
    .max(1024 * 1024 * 1024, "Maximum file size is 1 GB."),
  draftId: uuidSchema.optional().nullable(),
});

export const instagramScheduleSchema = z
  .object({
    socialAccountId: uuidSchema,
    taskId: uuidSchema,
    storagePath: z.string().min(1).optional().nullable(),
    hostedVideoUrl: z.string().trim().max(2048, "URL must be under 2048 characters.").url("Valid hostedVideoUrl is required.").optional().nullable(),
    caption: z.string().max(2200).optional().default(""),
    scheduledPublishAt: z.string().datetime({ offset: true }),
  })
  .refine((data) => Boolean(data.storagePath || data.hostedVideoUrl), {
    message: "Either storagePath or hostedVideoUrl is required.",
  });

export const validateHostedUrlSchema = z.object({
  url: z.string().trim().max(2048, "URL must be under 2048 characters.").url("Enter a valid HTTPS URL."),
});

export const updateDisplayNameSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters.")
    .max(80, "Display name must be under 80 characters."),
});

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(254, "Email address is too long."),
});

export const signUpSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(254, "Email address is too long."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be under 128 characters."),
  fullName: z
    .string()
    .trim()
    .max(80, "Full name must be under 80 characters.")
    .refine((val) => val.length === 0 || val.length >= 2, {
      message: "Full name must be at least 2 characters if provided.",
    }),
  dpdpConsent: z
    .boolean()
    .refine((val) => val === true, {
      message:
        "You must confirm you are 18+ and consent to the DPDP Privacy Notice & Terms to create an account.",
    }),
});

export const updatePasswordSchema = z
  .object({
    currentPassword: z.string().optional().default(""),
    newPassword: z
      .string()
      .min(6, "New password must be at least 6 characters.")
      .max(128, "Password must be under 128 characters."),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const saveGeminiKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(16, "Gemini API key appears too short.")
    .max(200, "Gemini API key appears too long.")
    .refine((val) => !/\s/.test(val), "Gemini API key cannot contain spaces."),
});

export const adminUserDecisionSchema = z.object({
  targetUserId: uuidSchema,
  action: z.enum(["approve", "reject", "suspend"]),
  reason: z.string().trim().max(400).optional().nullable(),
});

export const adminAccessWindowSchema = z
  .object({
    targetUserId: uuidSchema,
    mode: z.enum(["unlimited", "until_date", "custom_range"]),
    startsAt: z.string().datetime({ offset: true }).optional().nullable(),
    expiresAt: z.string().datetime({ offset: true }).optional().nullable(),
    reason: z.string().trim().max(400).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "until_date" && !val.expiresAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "An expiration date and time is required.",
        path: ["expiresAt"],
      });
    }
    if (val.mode === "custom_range") {
      if (!val.startsAt || !val.expiresAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Both start and end dates are required for a custom range.",
          path: ["expiresAt"],
        });
      } else if (Date.parse(val.expiresAt) <= Date.parse(val.startsAt)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "End date must be strictly after start date.",
          path: ["expiresAt"],
        });
      }
    }
  });

export const adminIgRequestActionSchema = z.object({
  requestId: uuidSchema,
  status: z.enum(["invite_sent", "rejected"]),
  note: z.string().trim().max(300).optional().nullable(),
});

export const adminFbRequestActionSchema = z.object({
  requestId: uuidSchema,
  status: z.enum(["invite_sent", "connected", "rejected"]),
  note: z.string().trim().max(300).optional().nullable(),
});

export const adminRoleChangeSchema = z.object({
  targetUserId: uuidSchema,
  role: z.enum(["user", "admin"]),
});

export const errorReportSubmitSchema = z.object({
  reportType: z.enum(["bug", "feature"]),
  taskId: uuidSchema.optional().nullable().default(null),
  platform: z.enum(["youtube", "facebook", "instagram"]).optional().nullable().default(null),
  channelName: z.string().trim().max(160).optional().nullable().default(null),
  route: z.string().trim().max(160).optional().nullable().default(null),
  errorCode: z.string().trim().max(80).optional().nullable().default(null),
  title: z
    .string()
    .trim()
    .min(3, "Please enter a short summary title (at least 3 characters).")
    .max(160, "Summary title must be under 160 characters."),
  errorSummary: z.string().trim().max(2000).optional().nullable().default(null),
  userNote: z
    .string()
    .trim()
    .min(5, "Please describe the bug or feature idea (at least 5 characters).")
    .max(4000, "Description must be under 4000 characters."),
  diagnosticPayload: z
    .record(z.string(), z.unknown())
    .optional()
    .nullable()
    .default({}),
});

export const adminErrorReportUpdateSchema = z.object({
  reportId: uuidSchema,
  status: z.enum(["open", "investigating", "planned", "resolved"]),
  adminNote: z.string().trim().max(1500).optional().nullable().default(null),
});

export const youtubeVideoIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{6,32}$/, "Invalid YouTube videoId.");

export const youtubePlaylistIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{8,64}$/, "Invalid YouTube playlistId.");

export const youtubePlaylistAddSchema = z.object({
  socialAccountId: uuidSchema,
  playlistId: youtubePlaylistIdSchema,
  videoId: youtubeVideoIdSchema,
});

export const deleteAccountSchema = z.object({
  confirmationEmail: z
    .string()
    .trim()
    .email("Please enter your valid account email address to confirm."),
});

export const createMcpTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Token name must be at least 2 characters.")
    .max(60, "Token name must be under 60 characters."),
  scopes: z
    .array(z.enum(["mcp:read", "mcp:ai", "mcp:write", "mcp:publish", "mcp:delete"]))
    .min(1, "Select at least one permission scope.")
    .transform((arr) => Array.from(new Set(arr))),
  expiresInDays: z
    .union([z.literal(7), z.literal(30), z.literal(90), z.literal(180), z.literal(365)])
    .default(30),
});

export function matchesConfirmationEmail(
  inputEmail: string,
  accountEmail: string
): boolean {
  const a = inputEmail.trim().toLowerCase();
  const b = accountEmail.trim().toLowerCase();
  return Boolean(a && b && a === b);
}

/**
 * Validates Facebook native scheduling window (10 minutes to 30 days in the future).
 */
export function validateFacebookScheduleWindow(isoDate: string): { valid: boolean; error?: string } {
  const targetMs = new Date(isoDate).getTime();
  if (isNaN(targetMs)) {
    return { valid: false, error: "Invalid scheduled publish date." };
  }

  const diffMs = targetMs - Date.now();
  const minMs = 10 * 60 * 1000; // 10 minutes
  const maxMs = 30 * 24 * 60 * 60 * 1000; // 30 days

  if (diffMs < minMs) {
    return {
      valid: false,
      error: "Facebook native scheduling requires the publish time to be at least 10 minutes in the future.",
    };
  }
  if (diffMs > maxMs) {
    return {
      valid: false,
      error: "Facebook native scheduling supports up to 30 days in advance.",
    };
  }
  return { valid: true };
}

/**
 * Safely parses unknown JSON payload against a Zod schema and formats error messages cleanly.
 */
export function parseBody<T>(
  schema: z.ZodType<T>,
  payload: unknown
): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const issues = result.error.issues.map((i) => i.message).join("; ");
  return { success: false, error: issues || "Invalid request payload." };
}
