"use client";

export type VerifyHostedUrlResult =
  | {
      ok: true;
      normalizedUrl: string;
      provider: string;
      sizeBytes: number | null;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Calls `/api/storage/validate-url` to normalize Google Drive / Dropbox / direct HTTPS
 * video URLs and verify public streamability before dispatching to Meta Graph APIs.
 */
export async function verifyHostedVideoUrlClient(
  rawUrl: string
): Promise<VerifyHostedUrlResult> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Paste a Google Drive, Dropbox, or direct HTTPS MP4 link first.",
    };
  }

  try {
    const res = await fetch("/api/storage/validate-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: trimmed }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.valid || !data.normalizedUrl) {
      return {
        ok: false,
        error: data?.error || "URL failed video reachability check.",
      };
    }

    return {
      ok: true,
      normalizedUrl: String(data.normalizedUrl),
      provider: typeof data.provider === "string" ? data.provider : "direct",
      sizeBytes: typeof data.sizeBytes === "number" ? data.sizeBytes : null,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : "Failed to validate Hosted Video URL.",
    };
  }
}

export function formatMetaPlatformsLabel(
  hasInstagram: boolean,
  hasFacebook: boolean
): string {
  if (hasInstagram && hasFacebook) return "Instagram and Facebook";
  if (hasInstagram) return "Instagram";
  if (hasFacebook) return "Facebook";
  return "Meta";
}
