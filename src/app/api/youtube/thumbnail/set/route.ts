import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { uuidSchema } from "@/lib/validation/schemas";
import { readBoundedFormData } from "@/lib/security/multipart";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const YOUTUBE_THUMBNAIL_SET_URL =
  "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024; // 2 MB YouTube limit
const MAX_THUMBNAIL_BODY_BYTES = MAX_THUMBNAIL_BYTES + 256 * 1024;
const ALLOWED_THUMBNAIL_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.UPLOAD_PROXY, `user:${user.id}:yt_thumb`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const bounded = await readBoundedFormData(request, MAX_THUMBNAIL_BODY_BYTES);
    if (!bounded.ok) {
      return bounded.response;
    }
    const formData = bounded.formData;
    const rawVideoId = ((formData.get("videoId") as string) || "").trim();
    const rawAccountId = ((formData.get("socialAccountId") as string) || "").trim();
    const thumbnailFile = formData.get("thumbnail") as File | null;

    if (!rawVideoId || !/^[a-zA-Z0-9_-]{6,32}$/.test(rawVideoId)) {
      return NextResponse.json({ error: "Invalid YouTube videoId." }, { status: 400 });
    }

    const parsedAccount = uuidSchema.safeParse(rawAccountId);
    if (!parsedAccount.success) {
      return NextResponse.json({ error: "Invalid socialAccountId." }, { status: 400 });
    }

    if (!thumbnailFile || !(thumbnailFile instanceof File)) {
      return NextResponse.json({ error: "Thumbnail file is required." }, { status: 400 });
    }

    if (thumbnailFile.size <= 0 || thumbnailFile.size > MAX_THUMBNAIL_BYTES) {
      return NextResponse.json(
        { error: "Thumbnail image must be between 1 byte and 2 MB." },
        { status: 400 }
      );
    }

    const mimeType = (thumbnailFile.type || "image/jpeg").toLowerCase();
    if (!ALLOWED_THUMBNAIL_MIMES.has(mimeType)) {
      return NextResponse.json(
        { error: "Thumbnail must be a JPEG, PNG, or WebP image." },
        { status: 400 }
      );
    }

    // 1. Verify YouTube channel ownership
    const { data: account, error: accountError } = await supabase
      .from("social_accounts")
      .select("id, platform")
      .eq("id", parsedAccount.data)
      .eq("user_id", user.id)
      .single();

    if (accountError || !account || account.platform !== "youtube") {
      return NextResponse.json(
        { error: "YouTube account not found or access denied." },
        { status: 404 }
      );
    }

    // 2. Obtain fresh access token
    const accessToken = await getValidAccessToken(parsedAccount.data, user.id);

    // 3. Upload thumbnail image bytes directly to YouTube thumbnails.set API
    const imageBytes = Buffer.from(await thumbnailFile.arrayBuffer());

    const response = await fetch(
      `${YOUTUBE_THUMBNAIL_SET_URL}?videoId=${encodeURIComponent(rawVideoId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": mimeType === "image/jpg" ? "image/jpeg" : mimeType,
        },
        body: imageBytes,
        signal: AbortSignal.timeout(20_000),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.warn("YouTube thumbnails.set returned status:", response.status, errorText);

      if (response.status === 403 && errorText.includes("thumbnailUploadForbidden")) {
        return NextResponse.json({
          success: false,
          warning:
            "Custom thumbnail could not be set. YouTube requires channel phone verification to upload custom thumbnails.",
          unverifiedChannel: true,
        });
      }

      let googleMessage = `Thumbnail upload failed (${response.status}).`;
      try {
        const parsed = JSON.parse(errorText);
        if (parsed?.error?.message) {
          googleMessage = String(parsed.error.message).slice(0, 200);
        }
      } catch {
        // Keep safe generic message
      }

      return NextResponse.json(
        { error: googleMessage },
        { status: response.status >= 400 && response.status < 600 ? response.status : 502 }
      );
    }

    const result = await response.json();
    return NextResponse.json({
      success: true,
      thumbnailUrl: result.items?.[0]?.default?.url || null,
    });
  } catch (error: any) {
    console.error("Error setting custom thumbnail:", error);
    return NextResponse.json(
      { error: "Failed to set custom YouTube thumbnail." },
      { status: 500 }
    );
  }
}
