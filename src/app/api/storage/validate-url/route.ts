import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseBody, validateHostedUrlSchema } from "@/lib/validation/schemas";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import { assertHostnameResolvesPublicly } from "@/lib/security/url-safety";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

function parseTotalSizeFromHeaders(headers: Headers): number | null {
  const contentRange = headers.get("content-range");
  if (contentRange) {
    const match = contentRange.match(/\/(\d+)$/);
    if (match?.[1]) {
      const total = Number(match[1]);
      if (Number.isFinite(total) && total > 0) return total;
    }
  }
  const len = headers.get("content-length");
  if (len) {
    const num = Number(len);
    if (Number.isFinite(num) && num > 1024) return num;
  }
  return null;
}

async function fetchPublicVideoStreamWithRedirectGuard(
  initialUrl: string,
  maxRedirects = 3
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:") {
      throw new Error("Redirects to non-HTTPS URLs are not permitted.");
    }
    if (parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) {
      throw new Error("Redirect target uses disallowed URL credentials or custom port.");
    }

    await assertHostnameResolvesPublicly(parsed.hostname);

    const res = await fetch(currentUrl, {
      method: "GET",
      headers: {
        Range: "bytes=0-1023",
        "User-Agent": "SocialHub-MediaCheck/1.0",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const location = res.headers.get("location");
      if (!location) {
        throw new Error(`Upstream returned redirect HTTP ${res.status} without Location header.`);
      }
      if (hop === maxRedirects) {
        throw new Error("URL exceeded maximum allowed redirects.");
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return { response: res, finalUrl: currentUrl };
  }

  throw new Error("URL validation failed during redirect resolution.");
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = await checkRateLimit(RATE_LIMITS.URL_VALIDATE, `user:${user.id}`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(validateHostedUrlSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    let normalized;
    try {
      normalized = normalizeHostedVideoUrl(parsed.data.url);
    } catch (err: any) {
      return NextResponse.json(
        { valid: false, error: err?.message || "Invalid URL." },
        { status: 400 }
      );
    }

    const { response: probeRes, finalUrl } = await fetchPublicVideoStreamWithRedirectGuard(
      normalized.normalizedUrl
    );

    await probeRes.body?.cancel().catch(() => {});

    if (!probeRes.ok && probeRes.status !== 206) {
      return NextResponse.json(
        {
          valid: false,
          error: `URL returned HTTP ${probeRes.status}. Ensure the file is shared publicly ("Anyone with the link → Viewer").`,
        },
        { status: 400 }
      );
    }

    const contentType = (probeRes.headers.get("content-type") || "").toLowerCase();

    if (
      finalUrl.includes("accounts.google.com") ||
      contentType.includes("text/html") ||
      contentType.includes("application/xhtml")
    ) {
      const driveHint =
        normalized.provider === "google-drive"
          ? "Google Drive returned a webpage instead of the MP4 stream — either sharing isn't set to 'Anyone with the link (Viewer)' OR Google Drive blocked this large file with a virus-scan confirmation page. Use Dropbox (?raw=1) or a direct CDN MP4 URL for large Reels."
          : "URL returned an HTML webpage instead of a direct video file stream (MP4/MOV).";

      return NextResponse.json({ valid: false, error: driveHint }, { status: 400 });
    }

    const isVideoStream =
      contentType.startsWith("video/") ||
      contentType.includes("application/octet-stream") ||
      contentType.includes("binary/octet-stream");

    if (!isVideoStream) {
      return NextResponse.json(
        {
          valid: false,
          error: `Unexpected content-type "${contentType || "unknown"}". Expected a direct MP4/MOV video stream.`,
        },
        { status: 400 }
      );
    }

    const sizeBytes = parseTotalSizeFromHeaders(probeRes.headers);
    if (sizeBytes && sizeBytes > 1024 * 1024 * 1024) {
      return NextResponse.json(
        {
          valid: false,
          error: "Hosted file exceeds Instagram's 1 GB maximum Reel size.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      normalizedUrl: normalized.normalizedUrl,
      provider: normalized.provider,
      contentType,
      sizeBytes,
    });
  } catch (err: any) {
    console.error("Hosted URL validation failed:", err);
    return NextResponse.json(
      {
        valid: false,
        error: err?.message || "Could not reach URL within timeout. Check the link and sharing permissions.",
      },
      { status: 400 }
    );
  }
}
