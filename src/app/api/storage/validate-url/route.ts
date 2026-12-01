import https from "https";
import type { IncomingHttpHeaders } from "http";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseBody, validateHostedUrlSchema } from "@/lib/validation/schemas";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import {
  assertHostnameResolvesPublicly,
  type PinnedPublicAddress,
} from "@/lib/security/url-safety";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

function parseTotalSizeFromHeaders(headers: IncomingHttpHeaders): number | null {
  const contentRange = typeof headers["content-range"] === "string" ? headers["content-range"] : null;
  if (contentRange) {
    const match = contentRange.match(/\/(\d+)$/);
    if (match?.[1]) {
      const total = Number(match[1]);
      if (Number.isFinite(total) && total > 0) return total;
    }
  }
  const len = typeof headers["content-length"] === "string" ? headers["content-length"] : null;
  if (len) {
    const num = Number(len);
    if (Number.isFinite(num) && num > 1024) return num;
  }
  return null;
}

/**
 * Performs a single HTTPS request pinned strictly to the already-validated public IP
 * address (prevents DNS rebinding TOCTOU) and immediately closes the socket after
 * inspecting headers.
 */
function pinnedHttpsProbe(
  targetUrl: URL,
  pinned: PinnedPublicAddress
): Promise<{ status: number; headers: IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: targetUrl.hostname,
        port: 443,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method: "GET",
        servername: targetUrl.hostname,
        lookup: (_host, opts, cb) => {
          if (typeof opts === "object" && opts && "all" in opts && opts.all) {
            cb(null, [{ address: pinned.address, family: pinned.family }]);
          } else {
            cb(null, pinned.address, pinned.family);
          }
        },
        headers: {
          Host: targetUrl.host,
          Range: "bytes=0-1023",
          "User-Agent": "SocialHub-MediaCheck/1.0",
          "Cache-Control": "no-store",
        },
        timeout: 12_000,
      },
      (res) => {
        const status = res.statusCode || 0;
        const headers = res.headers;
        res.destroy();
        resolve({ status, headers });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Could not reach URL within timeout."));
    });
    req.on("error", (err) => {
      reject(err);
    });
    req.end();
  });
}

async function fetchPublicVideoStreamWithRedirectGuard(
  initialUrl: string,
  maxRedirects = 3
): Promise<{ status: number; headers: IncomingHttpHeaders; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:") {
      throw new Error("Redirects to non-HTTPS URLs are not permitted.");
    }
    if (parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) {
      throw new Error("Redirect target uses disallowed URL credentials or custom port.");
    }

    const pinned = await assertHostnameResolvesPublicly(parsed.hostname);
    const { status, headers } = await pinnedHttpsProbe(parsed, pinned);

    if (status >= 300 && status < 400) {
      const locationHeader = headers.location;
      const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
      if (!location) {
        throw new Error(`Upstream returned redirect HTTP ${status} without Location header.`);
      }
      if (hop === maxRedirects) {
        throw new Error("URL exceeded maximum allowed redirects.");
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return { status, headers, finalUrl: currentUrl };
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

    const { status, headers, finalUrl } = await fetchPublicVideoStreamWithRedirectGuard(
      normalized.normalizedUrl
    );

    if (status !== 200 && status !== 206) {
      return NextResponse.json(
        {
          valid: false,
          error: `URL returned HTTP ${status}. Ensure the file is shared publicly ("Anyone with the link → Viewer").`,
        },
        { status: 400 }
      );
    }

    const rawCt = headers["content-type"];
    const contentType = (Array.isArray(rawCt) ? rawCt[0] : rawCt || "").toLowerCase();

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

    const sizeBytes = parseTotalSizeFromHeaders(headers);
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
